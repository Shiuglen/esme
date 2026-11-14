import { afterEach, describe, expect, it } from 'vitest'
import { botFalso, botonDeChat, deChat, vozDeChat, type BotFalso } from './bot-falso'
import { canalTelegram, crearTelegram, entranteDe, ErrorTelegram, FORMA_TOKEN, tapar } from './telegram'

// Un token falso y evidente: con la forma de uno de verdad para pasar la validación, pero no es de ningún bot.
const TOKEN = '123456:FALSO_token_de_prueba_000000000000000'
let bot: BotFalso | null = null
afterEach(async () => { await bot?.cerrar(); bot = null })

describe('el cliente de la Bot API', () => {
  it('getMe, sendMessage con botones, editar, contestar un botón y bajar una nota de voz', async () => {
    bot = await botFalso({ token: TOKEN })
    const tg = crearTelegram({ token: TOKEN, base: bot.base, intervaloMs: 0 })
    expect(await tg.getMe()).toEqual({ id: 4242, usuario: 'esme_prueba_bot', nombre: 'Esme de prueba' })
    const { message_id } = await tg.sendMessage('77', 'Hola', [[{ texto: 'Sí', dato: 'p:abc:s' }, { texto: 'No', dato: 'p:abc:n' }]])
    expect(bot.llamadas.at(-1)!.cuerpo).toMatchObject({ chat_id: '77', text: 'Hola', reply_markup: { inline_keyboard: [[{ text: 'Sí', callback_data: 'p:abc:s' }, { text: 'No', callback_data: 'p:abc:n' }]] } })
    await tg.editMessageText('77', String(message_id), 'Permitido')
    expect(bot.llamadas.at(-1)).toMatchObject({ metodo: 'editMessageText', cuerpo: { chat_id: '77', message_id, text: 'Permitido' } })
    await tg.answerCallbackQuery('cb1', 'Hecho')
    expect(bot.llamadas.at(-1)).toMatchObject({ metodo: 'answerCallbackQuery', cuerpo: { callback_query_id: 'cb1', text: 'Hecho' } })
    bot.ficheros.set('voice/v1.oga', new Uint8Array([1, 2, 3, 4]))
    expect([...await canalTelegram(tg).descargar('v1', 1000)]).toEqual([1, 2, 3, 4])
    await expect(canalTelegram(tg).descargar('v1', 2)).rejects.toThrow(/demasiado grande/)
  })

  it('getUpdates espera de verdad (sondeo largo) y con offset no repite lo ya visto', async () => {
    bot = await botFalso({ token: TOKEN, esperaMax: 2000 })
    const tg = crearTelegram({ token: TOKEN, base: bot.base })
    const t0 = Date.now()
    const llega = tg.getUpdates({ timeout: 50 })
    setTimeout(() => bot!.empujar(deChat(77, 'hola')), 150)
    const ups = await llega
    expect(Date.now() - t0).toBeGreaterThanOrEqual(100)
    expect(ups).toHaveLength(1)
    expect(bot.llamadas[0].cuerpo).toMatchObject({ timeout: 50, allowed_updates: ['message', 'callback_query'] })
    // con offset = el último + 1, lo visto ya no vuelve
    bot.empujar(deChat(77, 'otra'))
    const siguientes = await tg.getUpdates({ offset: ups[0].update_id + 1, timeout: 0 })
    expect(siguientes.map((u) => u.message?.text)).toEqual(['otra'])
  })

  it('un mensaje por segundo en cada chat (con el reloj inyectado), y los chats no se esperan entre sí', async () => {
    bot = await botFalso({ token: TOKEN })
    let reloj = 0
    const esperas: number[] = []
    const tg = crearTelegram({ token: TOKEN, base: bot.base, ahora: () => reloj, esperar: async (ms) => { esperas.push(ms); reloj += ms } })
    await Promise.all([tg.sendMessage('1', 'a'), tg.sendMessage('1', 'b'), tg.sendMessage('1', 'c'), tg.sendMessage('2', 'x')])
    // el chat 1 espera un segundo antes del segundo y del tercero; el 2 no espera a nadie
    expect(esperas).toEqual([1000, 1000])
    expect(bot.enviados().filter((l) => l.cuerpo.chat_id === '1').map((l) => l.cuerpo.text)).toEqual(['a', 'b', 'c'])
  })

  it('con 429 espera lo que dice retry_after y lo vuelve a intentar; lo demás no se reintenta', async () => {
    bot = await botFalso({ token: TOKEN })
    const esperas: number[] = []
    const tg = crearTelegram({ token: TOKEN, base: bot.base, intervaloMs: 0, esperar: async (ms) => { esperas.push(ms) } })
    bot.fallar('sendMessage', { codigo: 429, descripcion: 'Too Many Requests: retry after 3', retry_after: 3 }, 2)
    await tg.sendMessage('1', 'hola')
    expect(esperas).toEqual([3000, 3000])
    expect(bot.llamadas.filter((l) => l.metodo === 'sendMessage')).toHaveLength(3)
    bot.fallar('sendMessage', { codigo: 400, descripcion: 'Bad Request: chat not found' })
    await expect(tg.sendMessage('1', 'otra')).rejects.toMatchObject({ codigo: 400, reintentarEn: null })
    expect(esperas).toHaveLength(2)
  })

  it('tras MAX_REINTENTOS se rinde con el error de Telegram', async () => {
    bot = await botFalso({ token: TOKEN })
    const tg = crearTelegram({ token: TOKEN, base: bot.base, intervaloMs: 0, maxReintentos: 1, esperar: async () => {} })
    bot.fallar('sendMessage', { codigo: 429, descripcion: 'Too Many Requests', retry_after: 1 }, 5)
    await expect(tg.sendMessage('1', 'hola')).rejects.toBeInstanceOf(ErrorTelegram)
    expect(bot.llamadas.filter((l) => l.metodo === 'sendMessage')).toHaveLength(2)
  })

  it('el token no aparece en ningún error: ni el de Telegram ni el de no llegar', async () => {
    bot = await botFalso({ token: TOKEN })
    const malo = crearTelegram({ token: '999999:OTRO_token_falso_de_prueba_11111111', base: bot.base })
    const e1 = await malo.getMe().catch((e: Error) => e)
    expect(e1).toBeInstanceOf(ErrorTelegram)
    expect((e1 as ErrorTelegram).codigo).toBe(401)
    // sin servidor: el fetch falla con la URL (que lleva el token) a mano
    const roto = crearTelegram({ token: TOKEN, fetch: (async (url: string) => { throw new Error(`request to ${url} failed`) }) as unknown as typeof fetch })
    const e2 = await roto.getMe().catch((e: Error) => e)
    const e3 = await roto.descargar('voice/x.oga', 10).catch((e: Error) => e)
    for (const e of [e1, e2, e3]) {
      expect(String((e as Error).message)).not.toContain(TOKEN)
      expect(String((e as Error).stack)).not.toContain(TOKEN)
    }
    expect((e2 as Error).message).toContain('«token»')
  })
})

describe('tapar y la forma del token', () => {
  it('quita el token dado y cualquier cosa con su forma', () => {
    expect(tapar(`x ${TOKEN} y`, TOKEN)).toBe('x «token» y')
    expect(tapar('bot 987654321:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789 ok')).toBe('bot «token» ok')
    expect(tapar('https://api.telegram.org/bot987654321:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789/getMe')).toBe('https://api.telegram.org/bot«token»/getMe')
    expect(FORMA_TOKEN.test(TOKEN)).toBe(true)
    expect(FORMA_TOKEN.test('hola')).toBe(false)
    expect(FORMA_TOKEN.test(`${TOKEN}\n`)).toBe(false)
  })
})

describe('lo que llega, en la forma común', () => {
  it('texto, voz, botón y lo demás; los bots no cuentan', () => {
    expect(entranteDe({ update_id: 1, ...deChat(77, '/estado') })).toEqual({ tipo: 'texto', chat: '77', nombre: 'Ana', autor: '77', texto: '/estado' })
    expect(entranteDe({ update_id: 2, ...vozDeChat(77, 'v1', 4) })).toMatchObject({ tipo: 'voz', chat: '77', fichero: 'v1', segundos: 4, bytes: 4 })
    expect(entranteDe({ update_id: 3, ...botonDeChat(77, 'p:abc:s', 9) })).toMatchObject({ tipo: 'boton', chat: '77', dato: 'p:abc:s', mensaje: '9' })
    expect(entranteDe({ update_id: 4, message: { message_id: 1, chat: { id: 77, type: 'private' }, from: { id: 77 } } })).toMatchObject({ tipo: 'otro', chat: '77' })
    expect(entranteDe({ update_id: 5, message: { message_id: 1, chat: { id: 77, type: 'private' }, from: { id: 8, is_bot: true }, text: 'hola' } })).toBeNull()
    expect(entranteDe({ update_id: 6 })).toBeNull()
  })
})
