import { describe, expect, it } from 'vitest'
import { componer, type Hechos } from '../../main/conexiones/componer'
import { anilloDe, avisoDeExtra, avisoDeRitmo, extraDelDetalle, fraseDe, GRUPOS, enGrupos, filas, pasoDe, porConectar, sigueA } from './conexiones-orden'

const AHORA = Date.UTC(2026, 10, 12, 11, 0, 0)
const H = 3_600_000
const clave = (id: string, nombre: string, estado: Hechos['claves'][number]['estado'] = null) => ({ id, nombre, guardada: estado !== null, estado })

/** Lo mismo que enseña el laboratorio: Claude con sus dos ventanas, ChatGPT sin cuota y con una clave sin comprobar,
 *  Gemini instalado sin haberlo visto trabajar, y varias claves. */
const hechos = (cambios: Partial<Hechos> = {}): Hechos => ({
  motores: [{ id: 'claude-code', instalado: true }, { id: 'codex', instalado: true }, { id: 'gemini', instalado: true }],
  claves: [clave('anthropic', 'Anthropic (Claude)'), clave('openai', 'OpenAI', 'sin-comprobar'), clave('google', 'Google (Gemini)'), clave('openrouter', 'OpenRouter', 'comprobada'), clave('groq', 'Groq', 'rechazada'), clave('perplexity', 'Perplexity')],
  sesion: { 'claude-code': true },
  lecturas: {
    claude: { fuente: 'Claude Code', leido: AHORA - 4 * 60_000, ventanas: [{ clase: '5h', usado: 62, renueva: AHORA + 2 * H, agotada: false }, { clase: 'semana', usado: 38, renueva: AHORA + 100 * H, agotada: false }] },
    chatgpt: { fuente: 'Codex', leido: AHORA - 21 * 60_000, plan: 'plus', ventanas: [{ clase: '5h', usado: 100, renueva: AHORA + 47 * 60_000, agotada: true }, { clase: 'semana', usado: 71, renueva: AHORA + 60 * H, agotada: false }] },
  },
  tropiezos: {}, buenas: { 'claude-code': AHORA - 4 * 60_000 }, ahora: AHORA, sinSalidaMs: 6 * H, ...cambios,
})
const tarjetas = (cambios: Partial<Hechos> = {}) => componer(hechos(cambios))
const de = (fs: ReturnType<typeof filas>, id: string) => fs.find((f) => f.id === id)

describe('el orden del panel de conexiones', () => {
  it('hay una fila por conexión, no por proveedor, y lo que no está conectado no sale', () => {
    const fs = filas(tarjetas())
    expect(fs.map((f) => f.id)).toEqual(['claude:programa', 'clave:openrouter:clave', 'chatgpt:programa', 'chatgpt:clave', 'clave:groq:clave', 'gemini:programa'])
    expect(fs.some((f) => f.c.estado === 'sin-conectar')).toBe(false)
  })
  it('cada fila va al grupo de su estado: trabaja, está en pausa o le falta un paso', () => {
    const fs = filas(tarjetas())
    expect(de(fs, 'claude:programa')?.grupo).toBe('trabajan')
    expect(de(fs, 'clave:openrouter:clave')?.grupo).toBe('trabajan')
    expect(de(fs, 'chatgpt:programa')?.grupo).toBe('pausa')
    expect(de(fs, 'chatgpt:clave')?.grupo).toBe('falta')
    expect(de(fs, 'clave:groq:clave')?.grupo).toBe('falta')
    expect(de(fs, 'gemini:programa')?.grupo).toBe('falta')
    expect(de(filas(tarjetas({ sesion: { 'claude-code': false } })), 'claude:programa')?.grupo).toBe('falta')
  })
  it('los grupos salen en su orden, con su nombre, y los vacíos no salen', () => {
    expect(GRUPOS.map((g) => g.id)).toEqual(['trabajan', 'pausa', 'falta'])
    const g = enGrupos(filas(tarjetas()))
    expect(g.map((x) => [x.id, x.filas.length])).toEqual([['trabajan', 2], ['pausa', 1], ['falta', 3]])
    expect(g.map((x) => x.nombre)).toEqual(['Pueden trabajar ahora', 'En pausa', 'Les falta un paso'])
    const sinPausa = enGrupos(filas(tarjetas({ lecturas: {} })))
    expect(sinPausa.map((x) => x.id)).toEqual(['trabajan', 'falta'])
    expect(enGrupos([])).toEqual([])
  })
  it('una tarjeta con dos conexiones dice en cada fila cuál es la otra', () => {
    const fs = filas(tarjetas())
    expect(de(fs, 'chatgpt:programa')?.hermanas).toBe(1)
    expect(de(fs, 'claude:programa')?.hermanas).toBe(0)
  })
})

/** Claude a un paso que llega de sobra a la renovación: van 3 h de 5 y lleva el 30 %. */
const holgada = { claude: { fuente: 'Claude Code', leido: AHORA - 4 * 60_000, ventanas: [{ clase: '5h' as const, usado: 30, renueva: AHORA + 2 * H, agotada: false }] } }

describe('el anillo de una conexión', () => {
  const fila = (id: string, cambios: Partial<Hechos> = {}) => de(filas(tarjetas(cambios)), id)!.c
  it('enseña lo que queda de la ventana que aprieta, con su tono', () => {
    expect(anilloDe(fila('claude:programa', { lecturas: holgada }), AHORA)).toEqual({ queda: 70, tono: 'normal', dicho: 'queda 70 %' })
    const justa = { claude: { fuente: 'Claude Code', leido: AHORA, ventanas: [{ clase: '5h' as const, usado: 20, renueva: AHORA + H, agotada: false }, { clase: 'semana' as const, usado: 93, renueva: AHORA + 9 * H, agotada: false }] } }
    expect(anilloDe(fila('claude:programa', { lecturas: justa }), AHORA)).toEqual({ queda: 7, tono: 'peligro', dicho: 'queda 7 %' })
  })
  it('si a este ritmo no llega a renovarse, avisa aunque todavía quede: lo dice la frase, el anillo solo cambia de tono', () => {
    // van 3 h de 5 y lleva el 62 %: queda un 38 %, pero a este paso toca el tope antes de las 14:00
    expect(anilloDe(fila('claude:programa'), AHORA)).toEqual({ queda: 38, tono: 'atencion', dicho: 'queda 38 %' })
    // el ritmo nunca rebaja un tono peor
    const apurada = { claude: { fuente: 'Claude Code', leido: AHORA, ventanas: [{ clase: '5h' as const, usado: 95, renueva: AHORA + 2 * H, agotada: false }] } }
    expect(anilloDe(fila('claude:programa', { lecturas: apurada }), AHORA).tono).toBe('peligro')
  })
  it('sin cuota está vacío y en rojo; sin lectura o por uso no inventa un número', () => {
    expect(anilloDe(fila('chatgpt:programa'), AHORA)).toEqual({ queda: 0, tono: 'peligro', dicho: 'agotada' })
    expect(anilloDe(fila('clave:openrouter:clave'), AHORA)).toEqual({ queda: null, tono: 'normal', dicho: 'se paga por uso' })
    expect(anilloDe(fila('claude:programa', { lecturas: {} }), AHORA)).toEqual({ queda: null, tono: 'normal', dicho: 'sin dato todavía' })
    expect(anilloDe(fila('clave:groq:clave'), AHORA)).toEqual({ queda: null, tono: 'peligro', dicho: 'clave rechazada' })
  })
})

describe('quién sigue a una conexión', () => {
  it('otra que pueda trabajar ahora y sea de otro proveedor; con varias no se nombra una, porque el orden lo decide su historial', () => {
    const fs = filas(tarjetas())
    // a ChatGPT le pueden seguir Claude y OpenRouter
    expect(sigueA(de(fs, 'chatgpt:programa')!, fs)).toBe('otra de las tuyas')
    // a Claude solo le queda OpenRouter: ChatGPT está en pausa y su clave, sin comprobar
    expect(sigueA(de(fs, 'claude:programa')!, fs)).toBe('OpenRouter')
  })
  it('nunca otra cuenta del mismo proveedor: su clave no releva a su suscripción', () => {
    const fs = filas(tarjetas({ claves: [clave('anthropic', 'Anthropic (Claude)', 'comprobada')] }))
    expect(de(fs, 'claude:clave')?.grupo).toBe('trabajan')
    expect(sigueA(de(fs, 'claude:programa')!, fs)).toBeNull()
  })
  it('si no hay otra que pueda trabajar, nadie', () => {
    const fs = filas(tarjetas({ claves: [] }))
    expect(sigueA(de(fs, 'claude:programa')!, fs)).toBeNull()
  })
})

describe('el aviso de ritmo, para la frase de arriba', () => {
  it('nombra la que antes se queda sin plan, a qué hora y quién sigue', () => {
    expect(avisoDeRitmo(filas(tarjetas()), AHORA, 'Europe/Madrid')).toBe('A este ritmo, Claude llega al tope a las 13:50: entonces sigue OpenRouter.')
    expect(avisoDeRitmo(filas(tarjetas({ claves: [] })), AHORA, 'Europe/Madrid')).toBe('A este ritmo, Claude llega al tope a las 13:50. Conecta otra para que tu trabajo no pare.')
  })
  it('si todas llegan a renovarse, no hay aviso', () => {
    expect(avisoDeRitmo(filas(tarjetas({ lecturas: holgada })), AHORA, 'Europe/Madrid')).toBeNull()
  })
  it('una conexión en pausa no avisa de ritmo: ya está dicho que se agotó', () => {
    // ChatGPT lleva el 71 % de la semana, pero está sin cuota por su ventana de 5 h
    const solo = { chatgpt: hechos().lecturas.chatgpt }
    expect(avisoDeRitmo(filas(tarjetas({ lecturas: solo })), AHORA, 'Europe/Madrid')).toBeNull()
  })
})

describe('la frase de una fila', () => {
  const fila = (id: string, cambios: Partial<Hechos> = {}) => de(filas(tarjetas(cambios)), id)!.c
  it('la que trabaja dice cuándo se renueva la ventana que aprieta', () => {
    expect(fraseDe(fila('claude:programa', { lecturas: holgada }), AHORA, 'Europe/Madrid', null)).toBe('Ventana de 5 h: se renueva a las 14:00, en 2 h.')
    expect(fraseDe(fila('clave:openrouter:clave'), AHORA, 'Europe/Madrid', null)).toBe('Su proveedor la aceptó. Se paga por uso y está guardada en el llavero de tu sistema.')
    expect(fraseDe(fila('claude:programa', { lecturas: {} }), AHORA, 'Europe/Madrid', null)).toBe('Puede trabajar. Lo que queda de tu plan lo sabré en tu próxima tarea: lo cuenta su propio programa.')
  })
  it('la que a este ritmo no llega dice cuándo toca el tope, cuánto antes de renovarse y quién sigue entonces', () => {
    // queda un 38 % al paso de 62 en 3 h: 1 h 50 min. Se renueva a las 14:00
    expect(fraseDe(fila('claude:programa'), AHORA, 'Europe/Madrid', 'OpenRouter')).toBe('Ventana de 5 h: a este ritmo llega al tope a las 13:50, 10 min antes de renovarse. Entonces sigue OpenRouter.')
    expect(fraseDe(fila('claude:programa'), AHORA, 'Europe/Madrid', null)).toBe('Ventana de 5 h: a este ritmo llega al tope a las 13:50, 10 min antes de renovarse. Conecta otra para que tu trabajo no pare.')
    // la semana, igual: van 2 días de 7 y lleva el 38 %
    const semana = { claude: { fuente: 'Claude Code', leido: AHORA, ventanas: [{ clase: 'semana' as const, usado: 38, renueva: AHORA + 120 * H, agotada: false }] } }
    expect(fraseDe(fila('claude:programa', { lecturas: semana }), AHORA, 'Europe/Madrid', 'OpenRouter')).toBe('Semana: a este ritmo llega al tope el domingo a las 18:18, 2 días antes de renovarse. Entonces sigue OpenRouter.')
  })
  it('la que está en pausa dice cuándo vuelve y con quién sigue tu trabajo', () => {
    expect(fraseDe(fila('chatgpt:programa'), AHORA, 'Europe/Madrid', 'Claude')).toBe('Vuelve a las 12:47, en 47 min. Mientras, tu trabajo sigue con Claude.')
    expect(fraseDe(fila('chatgpt:programa'), AHORA, 'Europe/Madrid', null)).toBe('Vuelve a las 12:47, en 47 min. Conecta otro proveedor para que tu trabajo siga mientras.')
  })
  it('a la que le falta un paso dice cuál, sin culpar a nadie', () => {
    expect(fraseDe(fila('clave:groq:clave'), AHORA, undefined, null)).toBe('Su proveedor la rechazó o no se puede leer en este equipo.')
    expect(fraseDe(fila('gemini:programa'), AHORA, undefined, null)).toBe('Su programa está en tu ordenador, pero aún no lo he visto trabajar con tu sesión.')
    expect(fraseDe(fila('chatgpt:clave'), AHORA, undefined, null)).toBe('Guardada, sin comprobar todavía: lo sabrás en el primer uso.')
    expect(fraseDe(fila('claude:programa', { sesion: { 'claude-code': false } }), AHORA, undefined, null)).toBe('Tu sesión se cerró o caducó. Entra otra vez con tu cuenta; Esme no la ve ni la guarda.')
  })
  it('el paso que falta es un botón que dice lo que hace; a la que trabaja o espera no le falta ninguno', () => {
    expect(pasoDe(fila('clave:groq:clave'))).toBe('Cambiar la clave')
    expect(pasoDe(fila('chatgpt:clave'))).toBe('Probar la clave')
    expect(pasoDe(fila('gemini:programa'))).toBe('Entrar con mi cuenta')
    expect(pasoDe(fila('claude:programa', { sesion: { 'claude-code': false } }))).toBe('Entrar')
    expect(pasoDe(fila('claude:programa'))).toBeNull()
    expect(pasoDe(fila('chatgpt:programa'))).toBeNull()
  })
  it('ninguna frase nombra un programa de terminal: se habla de proveedores', () => {
    const todas = filas(tarjetas()).map((f) => fraseDe(f.c, AHORA, undefined, 'Claude')).join(' ')
    expect(todas).not.toMatch(/\bCLI\b|codex|claude code|gemini cli/i)
  })
})

describe('lo que falta por conectar', () => {
  it('se reparte en lo que ya pagas, lo que entra con clave y lo que todavía no se puede', () => {
    const p = porConectar(tarjetas())
    expect(p.conPlan.map((t) => t.id)).toEqual(expect.arrayContaining(['grok', 'copilot', 'qwen']))
    expect(p.conPlan.every((t) => t.conexiones.some((c) => c.via === 'programa'))).toBe(true)
    expect(p.conClave.map((t) => t.id)).toEqual(expect.arrayContaining(['clave:perplexity']))
    expect(p.conClave.every((t) => t.conexiones.length > 0 && t.conexiones.every((c) => c.via === 'clave'))).toBe(true)
    expect(p.todaviaNo.every((t) => t.conexiones.length === 0)).toBe(true)
    const ids = [...p.conPlan, ...p.conClave, ...p.todaviaNo].map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.sort()).toEqual(tarjetas().filter((t) => !t.conectada).map((t) => t.id).sort())
  })
  it('lo ya conectado no se ofrece otra vez', () => {
    const p = porConectar(tarjetas())
    expect([...p.conPlan, ...p.conClave, ...p.todaviaNo].some((t) => t.conectada)).toBe(false)
  })
})

describe('el uso extra de pago', () => {
  // Claude con su ventana de 5 horas acabada y gastando uso extra, que se paga aparte del plan
  const gastando = (cambios: Partial<Hechos> = {}) => filas(tarjetas({ lecturas: { claude: { fuente: 'Claude Code', leido: AHORA - 60_000, extra: 'gastando', ventanas: [{ clase: '5h', usado: 100, renueva: AHORA + 2 * H, agotada: false }] } }, ...cambios }))
  it('la fila lo dice antes que nada, con cuándo vuelve el plan', () => {
    const f = de(gastando(), 'claude:programa')!
    expect(fraseDe(f.c, AHORA, 'Europe/Madrid', 'OpenRouter')).toBe('Está gastando uso extra, que se paga aparte de tu plan. Tu plan vuelve a las 14:00, en 2 h.')
  })
  it('la frase de arriba también, y antes que el ritmo', () => {
    expect(avisoDeExtra(gastando())).toBe('Claude está gastando uso extra, que se paga aparte de tu plan.')
    expect(avisoDeExtra(filas(tarjetas()))).toBeNull()
  })
  it('activado pero sin gastarlo no cambia la fila', () => {
    const fs = filas(tarjetas({ lecturas: { claude: { fuente: 'Claude Code', leido: AHORA - 60_000, extra: 'activado', ventanas: [{ clase: '5h', usado: 30, renueva: AHORA + 2 * H, agotada: false }] } } }))
    expect(fraseDe(de(fs, 'claude:programa')!.c, AHORA, 'Europe/Madrid', null)).not.toMatch(/uso extra/)
    expect(avisoDeExtra(fs)).toBeNull()
  })
  it('el detalle cuenta lo que la fila no dijo: activado sí, gastando no (ya lo dice la fila)', () => {
    const c = de(gastando(), 'claude:programa')!.c
    expect(extraDelDetalle(c, fraseDe(c, AHORA, 'Europe/Madrid', null))).toBeNull()
    // si la fila habla de otra cosa (se cerró la sesión), el detalle sí lo cuenta
    expect(extraDelDetalle(c, 'Tu sesión se cerró o caducó.')?.texto).toBe('Está gastando uso extra, que se paga aparte de tu plan.')
    const activado = de(filas(tarjetas({ lecturas: { claude: { fuente: 'Claude Code', leido: AHORA - 60_000, extra: 'activado', ventanas: [] } } })), 'claude:programa')!.c
    expect(extraDelDetalle(activado, fraseDe(activado, AHORA, 'Europe/Madrid', null))?.texto).toBe('Tiene el uso extra activado: si se acaba tu plan, sigue y se cobra aparte.')
    expect(extraDelDetalle(de(filas(tarjetas()), 'claude:programa')!.c, '')).toBeNull()
  })
})

describe('tu clave de OpenRouter', () => {
  const con = (lectura: Hechos['lecturas'][string]) => de(filas(tarjetas({ lecturas: { ...hechos().lecturas, 'clave:openrouter': lectura } })), 'clave:openrouter:clave')!
  it('se paga por uso: la fila dice lo gastado hoy y este mes', () => {
    const f = con({ fuente: 'OpenRouter', leido: AHORA - 60_000, ventanas: [], gasto: { dia: 0.42, semana: 3.1, mes: 7.25 } })
    expect(fraseDe(f.c, AHORA, 'Europe/Madrid', null)).toBe('Se paga por uso: hoy llevas 0,42\u00a0US$ y este mes 7,25\u00a0US$.')
    // sin lo del mes, solo hoy
    expect(fraseDe(con({ fuente: 'OpenRouter', leido: AHORA, ventanas: [], gasto: { dia: 0.42 } }).c, AHORA, 'Europe/Madrid', null)).toBe('Se paga por uso: hoy llevas 0,42\u00a0US$.')
  })
  it('a quien no ha pagado, lo que manda son las peticiones gratis que le quedan hoy', () => {
    const f = con({ fuente: 'OpenRouter', leido: AHORA, ventanas: [{ clase: 'gratis', usado: 26, renueva: AHORA + 13 * H, agotada: false, de: 50 }], gasto: { dia: 0 } })
    expect(fraseDe(f.c, AHORA, 'Europe/Madrid', null)).toBe('Modelos gratis: te quedan 37 de 50 peticiones hoy.')
    expect(anilloDe(f.c, AHORA)).toMatchObject({ queda: 74 })
  })
  it('sin lectura, la frase de siempre', () => {
    expect(fraseDe(de(filas(tarjetas()), 'clave:openrouter:clave')!.c, AHORA, 'Europe/Madrid', null)).toBe('Su proveedor la aceptó. Se paga por uso y está guardada en el llavero de tu sistema.')
  })
})
