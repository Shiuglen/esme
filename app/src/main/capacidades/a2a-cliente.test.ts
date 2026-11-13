import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { capacidadesDeAgente, ClienteA2A, descubrir, leerTarjeta, textoDePartes, urlDeTarjeta, type DepsA2A } from './a2a-cliente'

// Un agente A2A 1.0 falso en 127.0.0.1:0 que habla los dos enlaces. Apunta lo que recibe para comprobarlo.
type Recibido = { metodo: string; ruta: string; cabeceras: IncomingMessage['headers']; cuerpo: Record<string, unknown> | null }
const recibidos: Recibido[] = []
const tareas = new Map<string, { estado: string; consultas: number; texto: string }>()
let servidor: Server, base = ''

function tareaJson(id: string) {
  const t = tareas.get(id)!
  return { id, contextId: 'ctx-1', status: { state: t.estado, ...(t.estado === 'TASK_STATE_INPUT_REQUIRED' ? { message: { role: 'ROLE_AGENT', messageId: 'm2', parts: [{ text: '¿En qué ciudad?' }] } } : {}) },
    ...(t.estado === 'TASK_STATE_COMPLETED' ? { artifacts: [{ artifactId: 'a1', name: 'Informe', parts: [{ text: `Eco: ${t.texto}` }, { data: { n: 1 } }] }] } : {}) }
}
function avanzar(id: string) {
  const t = tareas.get(id)!
  t.consultas++
  if (t.texto.includes('lento')) return                           // nunca acaba solo
  if (t.texto.includes('ciudad')) t.estado = 'TASK_STATE_INPUT_REQUIRED'
  else if (t.texto.includes('rompe')) t.estado = 'TASK_STATE_FAILED'
  else if (t.consultas >= 2) t.estado = 'TASK_STATE_COMPLETED'
}
function operar(metodo: string, params: Record<string, unknown>): { result?: unknown; error?: { code: number; message: string } } {
  if (metodo === 'SendMessage') {
    const m = params.message as { parts: Array<{ text: string }>; role: string; messageId: string }
    if (m.role !== 'ROLE_USER' || !m.messageId) return { error: { code: -32602, message: 'Invalid parameters' } }
    if (m.parts[0].text === 'hola directo') return { result: { message: { role: 'ROLE_AGENT', messageId: 'r1', parts: [{ text: 'Hola, soy un mensaje' }] } } }
    const id = `t${tareas.size + 1}`
    tareas.set(id, { estado: 'TASK_STATE_WORKING', consultas: 0, texto: m.parts[0].text })
    return { result: { task: tareaJson(id) } }
  }
  if (metodo === 'GetTask') {
    if (!tareas.has(params.id as string)) return { error: { code: -32001, message: 'Task not found' } }
    avanzar(params.id as string); return { result: tareaJson(params.id as string) }
  }
  if (metodo === 'CancelTask') { tareas.get(params.id as string)!.estado = 'TASK_STATE_CANCELED'; return { result: tareaJson(params.id as string) } }
  return { error: { code: -32601, message: 'Method not found' } }
}

beforeAll(async () => {
  servidor = createServer((req, res) => {
    let datos = ''
    req.on('data', (c) => { datos += c })
    req.on('end', () => {
      const cuerpo = datos ? JSON.parse(datos) : null
      recibidos.push({ metodo: req.method!, ruta: req.url!, cabeceras: req.headers, cuerpo })
      const json = (s: number, x: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)) }
      if (req.url === '/.well-known/agent-card.json') return json(200, {
        name: 'Agente del tiempo', description: 'Sabe del tiempo', version: '1.0.0',
        supportedInterfaces: [{ url: `${base}/grpc`, protocolBinding: 'GRPC', protocolVersion: '1.0' }, { url: `${base}/rpc`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }, { url: `${base}/rest`, protocolBinding: 'HTTP+JSON', protocolVersion: '1.0' }],
        capabilities: { streaming: false }, defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'],
        skills: [{ id: 'prevision', name: 'Previsión', description: 'El tiempo de mañana', tags: ['tiempo'], examples: ['¿Llueve en Madrid?'] }, { id: 'alertas.rojas', name: 'Alertas', description: 'Avisos', tags: [] }],
      })
      if (req.url === '/redirige') { res.writeHead(302, { location: 'https://otro.example/rpc' }); return res.end() }
      if (req.url === '/rpc') {
        if (req.headers.authorization !== 'Bearer token-falso') return json(401, { jsonrpc: '2.0', id: cuerpo.id, error: { code: -32600, message: 'sin token' } })
        const r = operar(cuerpo.method, cuerpo.params ?? {})
        return json(200, { jsonrpc: '2.0', id: cuerpo.id, ...r })
      }
      const m = /^\/rest(\/message:send|\/tasks\/([^/:]+)(:cancel)?)$/.exec(req.url!)
      if (m) {
        const metodo = m[1] === '/message:send' ? 'SendMessage' : m[3] ? 'CancelTask' : 'GetTask'
        const r = operar(metodo, metodo === 'SendMessage' ? cuerpo : { id: decodeURIComponent(m[2]) })
        return r.error ? json(r.error.code === -32001 ? 404 : 400, { error: r.error }) : json(200, r.result)
      }
      json(404, { error: 'no' })
    })
  })
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
})
afterAll(() => { servidor.close() })

let reloj = 0
const deps = (o: Partial<DepsA2A> = {}): DepsA2A => ({ fetch, token: async () => 'token-falso', esperar: async (ms) => { reloj += ms }, ahora: () => reloj, nuevoId: () => 'msg-1', ...o })

describe('la tarjeta', () => {
  it('la dirección conocida, o la que das si ya es un JSON', () => {
    expect(String(urlDeTarjeta('https://agente.example/algo'))).toBe('https://agente.example/.well-known/agent-card.json')
    expect(String(urlDeTarjeta('https://agente.example/mi-tarjeta.json'))).toBe('https://agente.example/mi-tarjeta.json')
    expect(urlDeTarjeta('file:///etc/passwd')).toBeNull()
    expect(urlDeTarjeta('https://yo:clave@agente.example')).toBeNull()
  })
  it('la descubre y elige la primera interfaz que habla (se salta gRPC)', async () => {
    const r = await descubrir(base, fetch)
    if (!r.ok) throw new Error(r.error)
    expect(r.tarjeta.interfaz).toEqual({ url: `${base}/rpc`, enlace: 'JSONRPC', version: '1.0' })
    expect(r.tarjeta.habilidades.map((h) => h.id)).toEqual(['prevision', 'alertas.rojas'])
    const pedida = recibidos.find((x) => x.ruta === '/.well-known/agent-card.json')!
    expect(pedida.cabeceras.authorization).toBeUndefined()           // la tarjeta es pública: el token no viaja
  })
  it('rechaza lo que no es una tarjeta 1.0 o no habla nada nuestro', () => {
    expect(leerTarjeta({ description: 'x' }, base).ok).toBe(false)
    expect(leerTarjeta({ name: 'x', url: base }, base)).toMatchObject({ ok: false, error: expect.stringContaining('supportedInterfaces') })
    expect(leerTarjeta({ name: 'x', supportedInterfaces: [{ url: 'g:1', protocolBinding: 'GRPC', protocolVersion: '1.0' }] }, base).ok).toBe(false)
  })
  it('las partes en texto: un fichero se nombra, no se vuelca', () => {
    expect(textoDePartes([{ text: 'a' }, { data: { b: 1 } }, { url: 'https://x/f.png', filename: 'f.png', mediaType: 'image/png' }, { raw: 'AAAA', filename: 'r.bin' }]))
      .toBe('a\n{"b":1}\n[fichero f.png (image/png): https://x/f.png]\n[fichero r.bin, 3 bytes]')
  })
})

describe('preguntar por JSON-RPC', () => {
  const rpc = { url: '', enlace: 'JSONRPC' as const, version: '1.0' }
  beforeAll(() => { rpc.url = `${base}/rpc` })

  it('SendMessage, sigue con GetTask hasta COMPLETED y devuelve los artefactos', async () => {
    recibidos.length = 0
    const r = await new ClienteA2A(rpc, deps()).preguntar('¿Llueve mañana?')
    expect(r).toMatchObject({ ok: true, datos: { estado: 'TASK_STATE_COMPLETED', contextId: 'ctx-1', artefactos: 1 } })
    expect(r.texto).toBe('## Informe\nEco: ¿Llueve mañana?\n{"n":1}')
    const [envio, ...seguir] = recibidos
    expect(envio.cabeceras['a2a-version']).toBe('1.0')
    expect(envio.cabeceras['content-type']).toBe('application/json')
    expect(envio.cuerpo).toEqual({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: {
      message: { messageId: 'msg-1', role: 'ROLE_USER', parts: [{ text: '¿Llueve mañana?' }] },
      configuration: { returnImmediately: true, acceptedOutputModes: ['text/plain', 'application/json'] } } })
    expect(seguir.map((x) => (x.cuerpo as { method: string }).method)).toEqual(['GetTask', 'GetTask'])
    expect((seguir[0].cuerpo as { params: unknown }).params).toEqual({ id: expect.stringMatching(/^t\d+$/) })
  })
  it('una respuesta directa en mensaje también vale', async () => {
    expect(await new ClienteA2A(rpc, deps()).preguntar('hola directo')).toMatchObject({ ok: true, texto: 'Hola, soy un mensaje' })
  })
  it('pasado el plazo, cancela la tarea en el otro lado (CancelTask) y lo dice', async () => {
    recibidos.length = 0
    const r = await new ClienteA2A(rpc, deps()).preguntar('algo lento', { plazoMs: 3000 })
    expect(r).toMatchObject({ ok: false, fallo: 'tiempo' })
    expect((recibidos.at(-1)!.cuerpo as { method: string }).method).toBe('CancelTask')
    const id = ((recibidos.at(-1)!.cuerpo as { params: { id: string } }).params.id)
    expect(tareas.get(id)!.estado).toBe('TASK_STATE_CANCELED')
  })
  it('una pausa por falta de datos se devuelve con la tarea para contestar', async () => {
    const r = await new ClienteA2A(rpc, deps()).preguntar('dime el tiempo de una ciudad')
    expect(r).toMatchObject({ ok: true, datos: { estado: 'TASK_STATE_INPUT_REQUIRED' } })
    expect(r.texto).toContain('¿En qué ciudad?')
  })
  it('FAILED es un fallo del servidor; sin token, de credencial', async () => {
    expect(await new ClienteA2A(rpc, deps()).preguntar('esto se rompe')).toMatchObject({ ok: false, fallo: 'servidor' })
    expect(await new ClienteA2A(rpc, deps({ token: async () => null })).preguntar('x')).toMatchObject({ ok: false, fallo: 'credencial' })
  })
  it('una redirección no se sigue (el token no viaja a otro sitio)', async () => {
    expect(await new ClienteA2A({ ...rpc, url: `${base}/redirige` }, deps()).preguntar('x')).toMatchObject({ ok: false, fallo: 'jaula' })
  })
  it('con tenant, va en cada petición', async () => {
    recibidos.length = 0
    await new ClienteA2A({ ...rpc, tenant: 'equipo-a' }, deps()).preguntar('hola directo')
    expect((recibidos[0].cuerpo as { params: { tenant: string } }).params.tenant).toBe('equipo-a')
  })
})

describe('preguntar por HTTP+JSON', () => {
  it('POST /message:send, GET /tasks/{id}, con application/a2a+json', async () => {
    recibidos.length = 0
    const r = await new ClienteA2A({ url: `${base}/rest`, enlace: 'HTTP+JSON', version: '1.0' }, deps()).preguntar('por rest')
    expect(r).toMatchObject({ ok: true, texto: expect.stringContaining('Eco: por rest') })
    expect(recibidos.map((x) => `${x.metodo} ${x.ruta.replace(/t\d+/, '{id}')}`)).toEqual(['POST /rest/message:send', 'GET /rest/tasks/{id}', 'GET /rest/tasks/{id}'])
    expect(recibidos[0].cabeceras['content-type']).toBe('application/a2a+json')
    expect(recibidos[0].cabeceras['a2a-version']).toBe('1.0')
  })
  it('y cancela por POST /tasks/{id}:cancel', async () => {
    recibidos.length = 0
    await new ClienteA2A({ url: `${base}/rest`, enlace: 'HTTP+JSON', version: '1.0' }, deps()).preguntar('lento por rest', { plazoMs: 2000 })
    expect(recibidos.at(-1)!.ruta).toMatch(/^\/rest\/tasks\/t\d+:cancel$/)
  })
})

describe('como capacidades', () => {
  it('una por habilidad, de clase execute, y se usan de punta a punta', async () => {
    const r = await descubrir(base, fetch)
    if (!r.ok) throw new Error(r.error)
    const caps = capacidadesDeAgente('tiempo', r.tarjeta, deps())
    expect(caps.map((c) => [c.id, c.clase])).toEqual([['a2a:tiempo:prevision', 'execute'], ['a2a:tiempo:alertas_rojas', 'execute']])
    expect(caps[0].descripcion).toContain('¿Llueve en Madrid?')
    expect(await caps[0].ejecutar({}, {})).toMatchObject({ ok: false, fallo: 'entrada' })
    expect(await caps[0].ejecutar({ mensaje: 'mañana' }, {})).toMatchObject({ ok: true, texto: expect.stringContaining('Eco: mañana') })
  })
})
