import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import type { Permiso } from '../taller/taller'
import { tallerFalso, terminada, type TallerFalso } from '../puerta/taller-falso'
import { botFalso, botonDeChat, botonDeGrupo, deChat, deGrupo, vozDeChat, type BotFalso, type Llamada } from './bot-falso'
import { hora } from './ordenes'
import { Rastro } from './rastro'
import { crearMensajeria, type Mensajeria, type Transcriptor } from './servicio'
import { huellaChat, huellaPersona } from './vincular'

// Tokens falsos y evidentes, con la forma de uno de verdad (si no, ni se intenta). Ninguno es de un bot.
const TOKEN = '123456:FALSO_token_de_prueba_000000000000000'
const MALO = '654321:FALSO_token_que_telegram_no_conoce_00'
const RAIZ = sep === '\\' ? 'C:\\' : '/'
const WEB = join(RAIZ, 'p', 'web')
const AHORA = new Date(2026, 10, 14, 10, 42).getTime()
const PERMISO: Permiso = { titulo: 'Ejecutar: npm test', clase: 'execute', opciones: [
  { id: 'si1', nombre: 'Permitir una vez', tipo: 'allow_once' }, { id: 'si2', nombre: 'Permitir siempre', tipo: 'allow_always' }, { id: 'no1', nombre: 'No', tipo: 'reject_once' }] }

type Montaje = { bot: BotFalso; taller: TallerFalso; respuestas: [string, string][]; m: Mensajeria; dir: string; lineas: string[]; rastro: Rastro; llavero: { guardado?: string } }
const vivos: { cerrar(): Promise<void> }[] = []
afterEach(async () => { for (const x of vivos.splice(0)) await x.cerrar() })

async function montar(o: { transcriptor?: Transcriptor; fetch?: typeof fetch; conectar?: boolean; dir?: string; llavero?: { guardado?: string } } = {}): Promise<Montaje> {
  const bot = await botFalso({ token: TOKEN, esperaMax: 150 })
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), 'esme-mensajeria-'))
  const respuestas: [string, string][] = []
  const base = tallerFalso()
  // el Taller de verdad: contestar un permiso lo quita y la tarea sigue
  const encargar = base.encargar.bind(base)
  const taller = Object.assign(base, {
    // como el Taller de verdad: crear una tarea ya es un cambio que se oye
    encargar: async (p: Parameters<TallerFalso['encargar']>[0]) => { const r = await encargar(p); base.mover(r.id, {}); return r },
    responder: (id: string, opcion: string) => { respuestas.push([id, opcion]); base.mover(id, { estado: 'trabajando', permiso: null }) },
  })
  const llavero = o.llavero ?? {}
  const lineas: string[] = []
  const rastro = new Rastro({ fichero: join(dir, 'rastro.jsonl'), ahora: () => AHORA })
  const m = crearMensajeria({
    fichero: join(dir, 'mensajeria.json'), taller, base: bot.base, espera: 1, intervaloMs: 0, ahora: () => AHORA, rastro,
    llavero: { leer: () => llavero.guardado, guardar: (t) => { llavero.guardado = t }, borrar: () => { delete llavero.guardado } },
    registro: (l) => lineas.push(l), esperar: (ms, s) => new Promise((ok) => { const t = setTimeout(ok, Math.min(ms, 20)); s?.addEventListener('abort', () => { clearTimeout(t); ok() }) }),
    ...(o.transcriptor ? { transcriptor: () => o.transcriptor! } : {}), ...(o.fetch ? { fetch: o.fetch } : {}),
  })
  vivos.push({ cerrar: async () => { await m.cerrar(); await bot.cerrar() } })
  await m.iniciar()
  if (o.conectar !== false && !llavero.guardado) {
    const r = await m.conectarTelegram(TOKEN)
    if (!r.ok) throw new Error(r.error)
  }
  return { bot, taller, respuestas, m, dir, lineas, rastro, llavero }
}
const textos = (b: BotFalso, chat?: string) => b.enviados().filter((l) => !chat || String(l.cuerpo.chat_id) === chat).map((l) => String(l.cuerpo.text))
const ultimoA = (b: BotFalso, chat: string): Llamada | undefined => b.llamadas.filter((l) => l.metodo === 'sendMessage' && String(l.cuerpo.chat_id) === chat).at(-1)
const botones = (l: Llamada | undefined): string[] => ((l?.cuerpo.reply_markup as { inline_keyboard?: { callback_data: string }[][] } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.callback_data)
const esperarTexto = (x: Montaje, re: RegExp, chat = '77') => x.bot.hasta(() => textos(x.bot, chat).some((t) => re.test(t)))

async function vincular(x: Montaje, chat = 77) {
  const c = x.m.codigo()
  if (!c.ok) throw new Error(c.error)
  x.bot.empujar(deChat(chat, `/vincular ${c.codigo}`))
  await esperarTexto(x, /^Vinculado/, String(chat))
}
/** Una tarea pedida desde el chat, en la última carpeta (la de una tarea tuya de antes). */
async function pedirDesde(x: Montaje, chat = 77, texto = 'Arregla el login') {
  if (!x.taller.lista().some((t) => t.carpeta === WEB)) await x.taller.encargar({ texto: 'Lo de antes', carpeta: WEB, origen: 'persona' })
  const antes = x.taller.lista().length
  x.bot.empujar(deChat(chat, texto))
  await x.bot.hasta(() => x.taller.lista().length > antes)
  await esperarTexto(x, /^Empiezo/, String(chat))
  return x.taller.lista().at(-1)!.id
}

describe('conectar el bot', () => {
  it('el token se comprueba con getMe y va al llavero; el sondeo empieza solo', async () => {
    const x = await montar()
    expect(x.llavero.guardado).toBe(TOKEN)
    expect(x.m.estado()).toMatchObject({ conectado: true, escuchando: true, bot: { usuario: 'esme_prueba_bot' }, chats: [], ignorados: 0 })
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'getUpdates'))
    expect(x.bot.llamadas.find((l) => l.metodo === 'getUpdates')!.cuerpo).toMatchObject({ timeout: 1 })
  })
  it('lo rechazado no se guarda: ni un token que Telegram no conoce, ni algo sin forma de token', async () => {
    const x = await montar({ conectar: false })
    expect(await x.m.conectarTelegram(MALO)).toMatchObject({ ok: false, error: expect.stringMatching(/no reconoce/) })
    expect(await x.m.conectarTelegram('hola')).toMatchObject({ ok: false })
    expect(x.llavero.guardado).toBeUndefined()
    expect(x.m.estado()).toMatchObject({ conectado: false, escuchando: false })
    expect(x.m.codigo()).toMatchObject({ ok: false })
  })
})

describe('vincular', () => {
  it('con el código bueno el chat queda vinculado; con uno malo, no (y se cuenta); caducado tampoco', async () => {
    const x = await montar()
    await vincular(x)
    expect(x.m.estado().chats).toEqual([{ huella: huellaChat('telegram', '77'), nombre: 'Ana', desde: AHORA }])
    expect(JSON.parse(readFileSync(join(x.dir, 'mensajeria.json'), 'utf8')).vinculados[0].persona).toBe(huellaPersona('telegram', '77'))
    // el mismo código ya no vale para otro chat
    x.m.codigo()
    x.bot.empujar(deChat(66, '/vincular 000000', 'Intrusa'))
    await esperarTexto(x, /Código incorrecto/, '66')
    expect(x.m.estado()).toMatchObject({ ignorados: 1 })
    expect(x.m.estado().chats).toHaveLength(1)
    expect(x.rastro.leer()).toEqual([expect.objectContaining({ accion: 'vincular', chat: huellaChat('telegram', '77') })])
  })
  it('un código caducado no vincula', async () => {
    let reloj = AHORA
    const bot = await botFalso({ token: TOKEN, esperaMax: 150 })
    const dir = mkdtempSync(join(tmpdir(), 'esme-mensajeria-'))
    const llave: { t?: string } = {}
    const m = crearMensajeria({ fichero: join(dir, 'm.json'), taller: Object.assign(tallerFalso(), { responder: () => {} }), base: bot.base, espera: 1, intervaloMs: 0, ahora: () => reloj,
      llavero: { leer: () => llave.t, guardar: (t) => { llave.t = t }, borrar: () => {} }, registro: () => {} })
    vivos.push({ cerrar: async () => { await m.cerrar(); await bot.cerrar() } })
    await m.conectarTelegram(TOKEN)
    const c = m.codigo()
    reloj += 10 * 60_000 + 1
    bot.empujar(deChat(77, `/vincular ${c.ok ? c.codigo : ''}`))
    await bot.hasta(() => bot.enviados().some((l) => /caducó/.test(String(l.cuerpo.text))))
    expect(m.estado().chats).toEqual([])
  })
  it('desvincular desde la app: el chat deja de existir para Esme', async () => {
    const x = await montar()
    await vincular(x)
    const h = x.m.estado().chats[0].huella
    expect(await x.m.desvincular(h)).toMatchObject({ ok: true, estado: { chats: [] } })
    x.bot.empujar(deChat(77, 'Arregla el login'))
    await x.bot.hasta(() => x.m.estado().ignorados === 1)
    expect(x.taller.hechos.filter((h) => h.startsWith('crear'))).toEqual([])
  })
})

describe('un chat ajeno no puede pedir ni aprobar nada', () => {
  it('su texto y su botón se ignoran y se cuentan; la tarea no se crea y el permiso no se contesta', async () => {
    const x = await montar()
    await vincular(x)
    const id = await pedirDesde(x)
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => botones(ultimoA(x.bot, '77')).length === 2)
    const [si] = botones(ultimoA(x.bot, '77'))
    const creadas = x.taller.hechos.filter((h) => h.startsWith('crear')).length
    x.bot.empujar(botonDeChat(66, si))
    x.bot.empujar(deChat(66, 'Borra la carpeta entera', 'Intrusa'))
    await x.bot.hasta(() => x.m.estado().ignorados === 2)
    expect(x.respuestas).toEqual([])
    expect(x.taller.hechos.filter((h) => h.startsWith('crear'))).toHaveLength(creadas)
    expect(textos(x.bot, '66')).toEqual([])   // ni se le contesta
  })
})

describe('en un grupo vinculado solo manda quien lo vinculó', () => {
  it('otra persona del grupo no puede pedir ni pulsar un botón; la que vinculó sí', async () => {
    const x = await montar()
    const c = x.m.codigo()
    if (!c.ok) throw new Error(c.error)
    x.bot.empujar(deGrupo(-1001, 501, `/vincular ${c.codigo}`))
    await esperarTexto(x, /^Vinculado/, '-1001')
    await x.taller.encargar({ texto: 'Lo de antes', carpeta: WEB, origen: 'persona' })
    // la compañera escribe en el grupo: se ignora y se cuenta, sin contestar
    const creadas = () => x.taller.hechos.filter((h) => h.startsWith('crear')).length
    const antes = creadas()
    x.bot.empujar(deGrupo(-1001, 502, 'Borra la carpeta entera'))
    await x.bot.hasta(() => x.m.estado().ignorados === 1)
    expect(creadas()).toBe(antes)
    // quien vinculó sí pide
    x.bot.empujar(deGrupo(-1001, 501, 'Arregla el login'))
    await x.bot.hasta(() => creadas() === antes + 1)
    const id = x.taller.lista().at(-1)!.id
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => botones(ultimoA(x.bot, '-1001')).length === 2)
    const [si] = botones(ultimoA(x.bot, '-1001'))
    // la compañera pulsa «Permitir»: no vale, y se le dice por qué
    x.bot.empujar(botonDeGrupo(-1001, 502, si))
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'answerCallbackQuery' && l.cuerpo.text === 'Solo quien vinculó este chat puede usarlo.'))
    expect(x.respuestas).toEqual([])
    expect(x.m.estado().ignorados).toBe(2)
    // quien vinculó sí
    x.bot.empujar(botonDeGrupo(-1001, 501, si))
    await x.bot.hasta(() => x.respuestas.length === 1)
    expect(x.respuestas).toEqual([[id, 'si1']])
    expect(x.rastro.leer().at(-1)).toMatchObject({ accion: 'permiso', autor: huellaPersona('telegram', '501'), chat: huellaChat('telegram', '-1001') })
  })
})

describe('tareas desde el chat', () => {
  it('texto libre: una tarea en la última carpeta, pedida por «Telegram» con la huella del chat', async () => {
    const x = await montar()
    await vincular(x)
    const id = await pedirDesde(x)
    expect(x.taller.hechos).toContain(`crear ${id} ${WEB} - puerta:tg${huellaChat('telegram', '77')}:Telegram`)
    expect(textos(x.bot, '77').at(-1)).toBe('Empiezo «Arregla el login» en web (en una copia aparte). Te aviso al acabar.')
    expect(x.rastro.leer().at(-1)).toMatchObject({ accion: 'tarea', tarea: id, chat: huellaChat('telegram', '77'), autor: huellaPersona('telegram', '77') })
    // nunca el texto en el rastro
    expect(readFileSync(join(x.dir, 'rastro.jsonl'), 'utf8')).not.toContain('login')
  })
  it('/estado, /parar 1; y otro chat vinculado no ve ni para lo tuyo', async () => {
    const x = await montar()
    await vincular(x)
    await vincular(x, 88)
    const id = await pedirDesde(x)
    x.bot.empujar(deChat(77, '/estado'))
    await esperarTexto(x, /^1\. «Arregla el login» · trabaja/)
    x.bot.empujar(deChat(88, '/parar 1'))
    await esperarTexto(x, /No hay tarea n\.º 1/, '88')
    x.bot.empujar(deChat(77, '/parar 1'))
    await esperarTexto(x, /^Parada: «Arregla el login»/)
    expect(x.taller.hechos).toContain(`parar ${id}`)
  })
  it('al acabar llega el recibo con los ficheros y los botones; aplicar pide confirmar y deja rastro', async () => {
    const x = await montar()
    await vincular(x)
    const id = await pedirDesde(x)
    x.taller.mover(id, terminada(2))
    await esperarTexto(x, /terminó\.\nComprobado: Su última comprobación pasó/)
    expect(botones(ultimoA(x.bot, '77'))).toEqual([`a:${id}`, `d:${id}`])
    expect(textos(x.bot, '77').at(-1)).toContain('· src/f0.ts (+5 −1)')
    x.bot.empujar(botonDeChat(77, `d:${id}`))
    await esperarTexto(x, /^Diff de «Arregla el login»:\ndiff --git/)
    x.bot.empujar(botonDeChat(77, `a:${id}`))
    await esperarTexto(x, /^¿Aplico «Arregla el login» a web\? 2 ficheros/)
    expect(x.taller.hechos).not.toContain(`aplicar ${id}`)   // sin confirmar, nada
    x.bot.empujar(botonDeChat(77, `ac:${id}`, 777))
    await x.bot.hasta(() => x.taller.hechos.includes(`aplicar ${id}`))
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'editMessageText' && l.cuerpo.message_id === 777 && /Aplicada a la carpeta \(2 ficheros\)/.test(String(l.cuerpo.text))))
    expect(x.rastro.leer().at(-1)).toMatchObject({ accion: 'aplicar', tarea: id })
  })
})

describe('permisos con botón', () => {
  it('«Permitir una vez» llega a la tarea; el mensaje queda dicho y el mismo botón otra vez ya no vale', async () => {
    const x = await montar()
    await vincular(x)
    const id = await pedirDesde(x)
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await esperarTexto(x, /te necesita\.\nClaude pide permiso: Ejecutar: npm test/)
    const pedido = ultimoA(x.bot, '77')!
    const [si, no] = botones(pedido)
    expect(si).toMatch(/^p:[A-Za-z0-9_-]{12}:s$/)
    expect(no).toMatch(/:n$/)
    x.bot.empujar(botonDeChat(77, si, 501))
    await x.bot.hasta(() => x.respuestas.length === 1)
    expect(x.respuestas).toEqual([[id, 'si1']])   // una vez, nunca «siempre»
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'editMessageText' && String(l.cuerpo.text).endsWith(`Permitido desde Telegram a las ${hora(AHORA)}.`)))
    expect(x.rastro.leer().at(-1)).toMatchObject({ accion: 'permiso', tarea: id, concedido: true, clase: 'execute' })
    // otra vez el mismo botón (aunque la tarea vuelva a pedir lo mismo): no vale
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => x.bot.llamadas.filter((l) => l.metodo === 'sendMessage' && /pide permiso/.test(String(l.cuerpo.text))).length === 2)
    x.bot.empujar(botonDeChat(77, si))
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'answerCallbackQuery' && /Ya se contestó/.test(String(l.cuerpo.text))))
    expect(x.respuestas).toHaveLength(1)
  })
  it('el botón solo vale en el chat al que se mandó, aunque el otro también sea tuyo', async () => {
    const x = await montar()
    await vincular(x)
    await vincular(x, 88)
    const id = await pedirDesde(x)
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => botones(ultimoA(x.bot, '77')).length === 2)
    x.bot.empujar(botonDeChat(88, botones(ultimoA(x.bot, '77'))[0]))
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'answerCallbackQuery' && /no es de este chat/.test(String(l.cuerpo.text))))
    expect(x.respuestas).toEqual([])
  })
  it('contestado en la ventana, el botón caduca y el mensaje lo dice', async () => {
    const x = await montar()
    await vincular(x)
    const id = await pedirDesde(x)
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => botones(ultimoA(x.bot, '77')).length === 2)
    const [si] = botones(ultimoA(x.bot, '77'))
    x.taller.mover(id, { estado: 'trabajando', permiso: null })   // la persona contestó en Esme
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'editMessageText' && /Ya se contestó en Esme/.test(String(l.cuerpo.text))))
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })   // y vuelve a pedir lo mismo: el botón viejo no lo contesta
    x.bot.empujar(botonDeChat(77, si))
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'answerCallbackQuery' && /ya no vale/.test(String(l.cuerpo.text))))
    expect(x.respuestas).toEqual([])
  })
  it('lo que no pediste desde el chat llega sin botones, salvo que enciendas «todas»', async () => {
    const x = await montar()
    await vincular(x)
    const { id } = await x.taller.encargar({ texto: 'Mía de la ventana', carpeta: WEB, origen: 'persona' })
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await esperarTexto(x, /te necesita en «Mía de la ventana»/)
    expect(botones(ultimoA(x.bot, '77'))).toEqual([])
    await x.m.ajustar({ permisos: 'todas' })
    x.taller.mover(id, { estado: 'trabajando', permiso: null })
    x.taller.mover(id, { estado: 'esperando', permiso: { ...PERMISO, titulo: 'Ejecutar: npm run build' } })
    await x.bot.hasta(() => botones(ultimoA(x.bot, '77')).length === 2)
  })
})

describe('notas de voz', () => {
  it('se transcribe, se enseña lo entendido y solo con «Empezar» se hace algo', async () => {
    const oidos: number[] = []
    const x = await montar({ transcriptor: async (audio) => { oidos.push(audio.length); return { texto: ' en nueva:  haz un juego de cartas ' } } })
    await vincular(x)
    x.bot.ficheros.set('voice/v1.oga', new Uint8Array([79, 103, 103, 83]))
    x.bot.empujar(vozDeChat(77, 'v1'))
    await esperarTexto(x, /^Entendí: «en nueva: haz un juego de cartas»/)
    expect(oidos).toEqual([4])
    expect(x.taller.hechos.filter((h) => h.startsWith('crear'))).toEqual([])
    const [empezar] = botones(ultimoA(x.bot, '77'))
    expect(empezar).toMatch(/^v:/)
    x.bot.empujar(botonDeChat(77, empezar))
    await x.bot.hasta(() => x.taller.hechos.some((h) => h.startsWith('crear')))
    expect(x.taller.hechos[0]).toMatch(/^crear t\d+ nueva - puerta:tg/)
    x.bot.empujar(botonDeChat(77, empezar))   // el botón vale una vez
    await x.bot.hasta(() => x.bot.llamadas.some((l) => l.metodo === 'answerCallbackQuery' && /ya no vale/.test(String(l.cuerpo.text))))
    expect(x.taller.hechos.filter((h) => h.startsWith('crear'))).toHaveLength(1)
  })
  it('sin con qué transcribir, lo dice', async () => {
    const x = await montar()
    await vincular(x)
    x.bot.empujar(vozDeChat(77, 'v1'))
    await esperarTexto(x, /conecta OpenAI o Google/)
  })
})

describe('ntfy', () => {
  let srv: Server | null = null
  afterEach(() => { srv?.close(); srv = null })
  it('sin detalles de serie: solo «Esme te necesita», aunque Telegram esté apagado', async () => {
    const llegadas: string[] = []
    srv = createServer((req, res) => { const t: Buffer[] = []; req.on('data', (c: Buffer) => t.push(c)); req.on('end', () => { llegadas.push(`${req.url} ${Buffer.concat(t).toString()}`); res.end('{}') }) })
    await new Promise<void>((ok) => srv!.listen(0, '127.0.0.1', ok))
    const x = await montar({ conectar: false })
    const r = await x.m.ajustar({ ntfy: { encendido: true, servidor: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` } })
    if (!r.ok) throw new Error(r.error)
    const tema = r.estado.preferencias.ntfy.tema
    expect(tema).toMatch(/^esme-[0-9a-f]{32}$/)
    const { id } = await x.taller.encargar({ texto: 'Arregla el login', carpeta: WEB, origen: 'persona' })
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => llegadas.length === 1)
    expect(llegadas).toEqual([`/${tema} Esme te necesita`])
  })
})

describe('el sondeo', () => {
  it('guarda el offset: al volver no se repite lo ya visto; apagado, deja de preguntar', async () => {
    const llavero: { guardado?: string } = {}
    const x = await montar({ llavero })
    await vincular(x)
    const guardado = JSON.parse(readFileSync(join(x.dir, 'mensajeria.json'), 'utf8'))
    expect(guardado.offset).toBeGreaterThan(100)
    await x.m.cerrar()
    const y = await montar({ dir: x.dir, llavero })
    expect(y.m.estado()).toMatchObject({ conectado: true, escuchando: true, chats: [{ nombre: 'Ana' }] })
    await y.bot.hasta(() => y.bot.llamadas.some((l) => l.metodo === 'getUpdates'))
    expect(y.bot.llamadas.find((l) => l.metodo === 'getUpdates')!.cuerpo.offset).toBe(guardado.offset)
    await y.m.ajustar({ encendido: false })
    expect(y.m.estado().escuchando).toBe(false)
    const n = y.bot.llamadas.filter((l) => l.metodo === 'getUpdates').length
    await new Promise((ok) => setTimeout(ok, 250))
    expect(y.bot.llamadas.filter((l) => l.metodo === 'getUpdates')).toHaveLength(n)
  })
  it('un 401 en el sondeo lo para y lo dice', async () => {
    const x = await montar()
    x.bot.fallar('getUpdates', { codigo: 401, descripcion: 'Unauthorized' }, 50)
    await x.bot.hasta(() => !x.m.estado().escuchando)
    expect(x.m.estado().ultimoError).toMatch(/ya no reconoce este bot/)
  })
})

describe('el token no sale nunca', () => {
  it('ni en el fichero, ni en el rastro, ni en el registro, ni en el estado, ni en un error', async () => {
    // un fetch que falla diciendo la URL (que lleva el token), como hacen algunos
    let fallar = false
    const fetchTraidor = (async (url: string, init?: RequestInit) => {
      if (fallar && String(url).includes('getUpdates')) throw new Error(`request to ${url} failed, reason: ECONNRESET`)
      return fetch(url, init)
    }) as unknown as typeof fetch
    const x = await montar({ fetch: fetchTraidor })
    await vincular(x)
    const id = await pedirDesde(x)
    x.taller.mover(id, { estado: 'esperando', permiso: PERMISO })
    await x.bot.hasta(() => botones(ultimoA(x.bot, '77')).length === 2)
    x.bot.empujar(botonDeChat(77, botones(ultimoA(x.bot, '77'))[0]))
    await x.bot.hasta(() => x.respuestas.length === 1)
    fallar = true
    await x.bot.hasta(() => x.lineas.some((l) => /ECONNRESET/.test(l)))
    const errores = [x.m.estado().ultimoError, (await x.m.conectarTelegram(MALO) as { error?: string }).error]
    const escrito = readdirSync(x.dir).map((f) => readFileSync(join(x.dir, f), 'utf8')).join('\n')
    const todo = [escrito, ...x.lineas, JSON.stringify(x.m.estado()), ...errores, ...x.bot.llamadas.map((l) => JSON.stringify(l.cuerpo))].join('\n')
    expect(todo).not.toContain(TOKEN)
    expect(todo).not.toContain(TOKEN.split(':')[1])
    expect(todo).not.toContain(MALO.split(':')[1])
    expect(x.lineas.join('\n')).toContain('«token»')
  })
})
