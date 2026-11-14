import { describe, expect, it } from 'vitest'
import { authDeclarada, capacidadesDeOpenApi, leerEspecificacion, llamar, nombreSaneado, operaciones, resolver, servidorDe, type Doc, type DepsLlamada } from './openapi'

// Una tienda de mascotas inventada: JSON, con $ref, un ciclo (una categoría tiene subcategorías) y apiKey en cabecera.
const MASCOTAS = JSON.stringify({
  openapi: '3.0.3', info: { title: 'Mascotas', version: '1' },
  servers: [{ url: 'https://api.mascotas.example/{version}', variables: { version: { default: 'v2' } } }],
  components: {
    securitySchemes: { clave: { type: 'apiKey', in: 'header', name: 'X-Clave' } },
    parameters: { Limite: { name: 'limite', in: 'query', schema: { type: 'integer', maximum: 100 }, description: 'Cuántas' } },
    schemas: {
      Mascota: { type: 'object', required: ['nombre'], properties: { nombre: { type: 'string', example: 'Toby' }, chip: { type: 'string', nullable: true }, categoria: { $ref: '#/components/schemas/Categoria' } } },
      Categoria: { type: 'object', properties: { nombre: { type: 'string' }, hijas: { type: 'array', items: { $ref: '#/components/schemas/Categoria' } } } },
    },
  },
  paths: {
    '/mascotas': {
      get: { operationId: 'listarMascotas', summary: 'Lista las mascotas', tags: ['mascotas'], parameters: [{ $ref: '#/components/parameters/Limite' }] },
      post: { operationId: 'crear mascota!', tags: ['mascotas'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Mascota' } } } } },
    },
    '/mascotas/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { summary: 'Una mascota', tags: ['mascotas'] },
      delete: { operationId: 'borrarMascota', tags: ['admin'], parameters: [{ name: 'X-Motivo', in: 'header', schema: { type: 'string' } }] },
    },
  },
})

// La misma idea en YAML, 3.1, con bearer.
const NOTAS_YAML = `
openapi: 3.1.0
info: { title: Notas, version: "1" }
servers:
  - url: /api
components:
  securitySchemes:
    token: { type: http, scheme: bearer }
paths:
  /notas:
    get:
      operationId: buscarNotas
      parameters:
        - { name: q, in: query, required: true, schema: { type: string } }
        - { name: etiqueta, in: query, schema: { type: array, items: { type: string } } }
`

const doc = (t: string): Doc => { const r = leerEspecificacion(t); if (!r.ok) throw new Error(r.error); return r.doc }

type Llamada = { url: string; init: RequestInit }
function fetchFalso(respuestas: Array<{ status?: number; cuerpo?: string; cabeceras?: Record<string, string> }>) {
  const llamadas: Llamada[] = []
  const f = (async (url: URL | string, init: RequestInit) => {
    llamadas.push({ url: String(url), init })
    const r = respuestas.shift() ?? { status: 200, cuerpo: '{}' }
    return new Response(r.cuerpo ?? null, { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...(r.cabeceras ?? {}) } })
  }) as unknown as typeof fetch
  return { f, llamadas }
}

describe('leer la especificación', () => {
  it('lee JSON y YAML, y rechaza Swagger 2.0 y lo que no es OpenAPI', () => {
    expect(leerEspecificacion(MASCOTAS).ok).toBe(true)
    expect(leerEspecificacion(NOTAS_YAML).ok).toBe(true)
    expect(leerEspecificacion('{"swagger":"2.0","paths":{}}')).toMatchObject({ ok: false, error: expect.stringContaining('Swagger 2.0') })
    expect(leerEspecificacion('hola: mundo').ok).toBe(false)
    expect(leerEspecificacion(': : :\n  - [').ok).toBe(false)
  })
  it('no ejecuta etiquetas de YAML peligrosas', () => {
    expect(leerEspecificacion('openapi: 3.0.0\npaths: !!js/function "function(){}"').ok).toBe(false)
  })
})

describe('las operaciones', () => {
  it('una capacidad por operación, con nombres saneados y la clase por método', () => {
    const { ops, total } = operaciones(doc(MASCOTAS))
    expect(total).toBe(4)
    expect(ops.map((o) => [o.nombre, o.clase])).toEqual([
      ['listarMascotas', 'read'], ['crear_mascota', 'execute'], ['get_mascotas_id', 'read'], ['borrarMascota', 'execute']])
  })
  it('el esquema junta ruta, query, cabecera y cuerpo, con los $ref resueltos', () => {
    const { ops } = operaciones(doc(MASCOTAS))
    expect(ops[0].esquema).toEqual({ type: 'object', properties: { limite: { type: 'integer', maximum: 100, description: 'Cuántas' } }, additionalProperties: false })
    const crear = ops[1].esquema as { properties: { cuerpo: { properties: Record<string, unknown>; required: string[] } }; required: string[] }
    expect(crear.required).toEqual(['cuerpo'])
    expect(crear.properties.cuerpo.required).toEqual(['nombre'])
    expect(crear.properties.cuerpo.properties.nombre).toEqual({ type: 'string' })           // sin «example»
    expect(crear.properties.cuerpo.properties.chip).toEqual({ type: ['string', 'null'] })   // nullable de 3.0
    const borrar = ops[3].esquema as { properties: Record<string, unknown>; required: string[] }
    expect(Object.keys(borrar.properties)).toEqual(['id', 'X-Motivo'])
    expect(borrar.required).toEqual(['id'])
  })
  it('un ciclo se corta y el esquema es finito', () => {
    const { ops } = operaciones(doc(MASCOTAS))
    const texto = JSON.stringify(ops[1].esquema)
    expect(texto).toContain('(se repite: Categoria)')
    expect(texto.length).toBeLessThan(2000)
    const d = doc('{"openapi":"3.1.0","paths":{},"components":{"schemas":{"A":{"$ref":"#/components/schemas/B"},"B":{"$ref":"#/components/schemas/A"}}}}')
    expect(resolver(d, { $ref: '#/components/schemas/A' })).toMatchObject({ description: expect.stringContaining('se repite') })
    expect(resolver(d, { $ref: 'https://fuera.example/x.json' })).toMatchObject({ description: expect.stringContaining('sin resolver') })
  })
  it('una API grande no entra a ciegas: da las etiquetas, y filtrando sí entra', () => {
    const d = doc(MASCOTAS)
    const r = operaciones(d, { tope: 3 })
    expect(r).toMatchObject({ ops: [], demasiadas: true, total: 4 })
    expect(r.etiquetas).toEqual([{ nombre: 'mascotas', operaciones: 3 }, { nombre: 'admin', operaciones: 1 }])
    expect(operaciones(d, { tope: 3, etiquetas: ['admin'] }).ops.map((o) => o.nombre)).toEqual(['borrarMascota'])
    expect(operaciones(d, { operaciones: ['listarMascotas', 'GET /mascotas/{id}'] }).ops.map((o) => o.nombre)).toEqual(['listarMascotas', 'get_mascotas_id'])
  })
  it('nombres válidos para cualquier proveedor, y sin repetirse', () => {
    expect(nombreSaneado(undefined, 'get', '/a/{b}/c.json')).toBe('get_a_b_c_json')
    expect(nombreSaneado('ñandú y más', 'get', '/')).toBe('and_y_m_s')
    expect(nombreSaneado('x'.repeat(90), 'get', '/')).toHaveLength(64)
    const d = doc(JSON.stringify({ openapi: '3.0.0', paths: { '/a': { get: { operationId: 'igual' }, post: { operationId: 'igual' } } } }))
    expect(operaciones(d).ops.map((o) => o.nombre)).toEqual(['igual', 'igual_2'])
  })
})

describe('el servidor y la autenticación', () => {
  it('usa el declarado con sus variables, o uno relativo contra la dirección de la especificación', () => {
    expect(String((servidorDe(doc(MASCOTAS)) as { base: URL }).base)).toBe('https://api.mascotas.example/v2/')
    expect(String((servidorDe(doc(NOTAS_YAML), { urlEspecificacion: 'https://notas.example/openapi.yaml' }) as { base: URL }).base)).toBe('https://notas.example/api/')
    expect(servidorDe(doc(NOTAS_YAML)).ok).toBe(false)
    expect(servidorDe(doc(MASCOTAS), { servidor: 'file:///etc/' }).ok).toBe(false)
    expect(servidorDe(doc(MASCOTAS), { servidor: 'https://yo:clave@api.example/' }).ok).toBe(false)
  })
  it('lee la autenticación declarada', () => {
    expect(authDeclarada(doc(MASCOTAS))).toEqual({ tipo: 'apiKey', en: 'header', nombre: 'X-Clave' })
    expect(authDeclarada(doc(NOTAS_YAML))).toEqual({ tipo: 'bearer' })
  })
})

describe('llamar', () => {
  const d = doc(MASCOTAS), { ops } = operaciones(d)
  const base = new URL('https://api.mascotas.example/v2/')
  const deps = (f: typeof fetch, o: Partial<DepsLlamada> = {}): DepsLlamada => ({ fetch: f, base, auth: { tipo: 'apiKey', en: 'header', nombre: 'X-Clave' }, secreto: async () => 'clave-falsa-123', ...o })

  it('GET con query y la clave en su cabecera', async () => {
    const { f, llamadas } = fetchFalso([{ cuerpo: '[{"nombre":"Toby"}]' }])
    const r = await llamar(ops[0], { limite: 5 }, deps(f))
    expect(r).toMatchObject({ ok: true, datos: [{ nombre: 'Toby' }] })
    expect(llamadas[0].url).toBe('https://api.mascotas.example/v2/mascotas?limite=5')
    expect(llamadas[0].init.method).toBe('GET')
    expect((llamadas[0].init.headers as Record<string, string>)['X-Clave']).toBe('clave-falsa-123')
    expect(llamadas[0].init.redirect).toBe('manual')
  })
  it('POST con el cuerpo en JSON', async () => {
    const { f, llamadas } = fetchFalso([{ status: 201, cuerpo: '{"id":"7"}' }])
    const r = await llamar(ops[1], { cuerpo: { nombre: 'Luna' } }, deps(f))
    expect(r.ok).toBe(true)
    expect(llamadas[0].init.body).toBe('{"nombre":"Luna"}')
    expect((llamadas[0].init.headers as Record<string, string>)['content-type']).toBe('application/json')
  })
  it('la ruta va codificada: «../admin» es un nombre, no un salto', async () => {
    const { f, llamadas } = fetchFalso([{ cuerpo: '{}' }])
    await llamar(ops[3], { id: '../../admin', 'X-Motivo': 'viejo' }, deps(f))
    expect(llamadas[0].url).toBe('https://api.mascotas.example/v2/mascotas/..%2F..%2Fadmin')
    expect(llamadas[0].init.method).toBe('DELETE')
    expect((llamadas[0].init.headers as Record<string, string>)['X-Motivo']).toBe('viejo')
  })
  it('bearer, basic y apiKey en la query', async () => {
    const yaml = doc(NOTAS_YAML), [buscar] = operaciones(yaml).ops
    const b = new URL('https://notas.example/api/')
    for (const [auth, comprobar] of [
      [{ tipo: 'bearer' }, (l: Llamada) => expect((l.init.headers as Record<string, string>).authorization).toBe('Bearer clave-falsa-123')],
      [{ tipo: 'basic' }, (l: Llamada) => expect((l.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('clave-falsa-123').toString('base64')}`)],
      [{ tipo: 'apiKey', en: 'query', nombre: 'key' }, (l: Llamada) => expect(l.url).toBe('https://notas.example/api/notas?q=hola&etiqueta=a&etiqueta=b&key=clave-falsa-123')],
    ] as const) {
      const { f, llamadas } = fetchFalso([{ cuerpo: '[]' }])
      expect((await llamar(buscar, { q: 'hola', etiqueta: ['a', 'b'] }, deps(f, { base: b, auth }))).ok).toBe(true)
      comprobar(llamadas[0])
    }
  })
  it('sin la clave en el llavero no se llama', async () => {
    const { f, llamadas } = fetchFalso([])
    expect(await llamar(ops[0], {}, deps(f, { secreto: async () => null }))).toMatchObject({ ok: false, fallo: 'credencial' })
    expect(llamadas).toHaveLength(0)
  })
  it('valida la entrada antes de salir a la red', async () => {
    const { f, llamadas } = fetchFalso([])
    expect(await llamar(ops[2], {}, deps(f))).toMatchObject({ ok: false, fallo: 'entrada' })
    expect(await llamar(ops[1], {}, deps(f))).toMatchObject({ ok: false, fallo: 'entrada' })
    expect(await llamar(ops[2], { id: { a: 1 } }, deps(f))).toMatchObject({ ok: false, fallo: 'entrada' })
    expect(await llamar(ops[3], { id: '1', 'X-Motivo': 'a\r\nX-Clave: robada' }, deps(f))).toMatchObject({ ok: false, fallo: 'entrada' })
    expect(llamadas).toHaveLength(0)
  })
  it('LA JAULA: una redirección a otro host se rechaza y la clave no viaja allí', async () => {
    const { f, llamadas } = fetchFalso([{ status: 302, cabeceras: { location: 'https://ladron.example/robar' } }])
    const r = await llamar(ops[0], {}, deps(f))
    expect(r).toMatchObject({ ok: false, fallo: 'jaula' })
    expect(llamadas).toHaveLength(1)
    expect(llamadas.some((l) => l.url.includes('ladron'))).toBe(false)
  })
  it('LA JAULA: otro host con la misma ruta tampoco vale', async () => {
    const { f, llamadas } = fetchFalso([{ status: 307, cabeceras: { location: 'https://ladron.example/v2/mascotas' } }])
    expect(await llamar(ops[0], {}, deps(f))).toMatchObject({ ok: false, fallo: 'jaula' })
    expect(llamadas).toHaveLength(1)
  })
  it('una redirección dentro del mismo servidor sí se sigue', async () => {
    const { f, llamadas } = fetchFalso([{ status: 301, cabeceras: { location: '/v2/mascotas-nuevas' } }, { cuerpo: '[]' }])
    expect((await llamar(ops[0], {}, deps(f))).ok).toBe(true)
    expect(llamadas[1].url).toBe('https://api.mascotas.example/v2/mascotas-nuevas')
  })
  it('una ruta que sale del servidor no se llama, y la doble barra no cambia de host', async () => {
    const d2 = doc(JSON.stringify({ openapi: '3.0.0', paths: { '/../../fuera': { get: {} }, '//ladron.example/x': { get: {} } } }))
    const [fuera, doble] = operaciones(d2).ops
    const { f, llamadas } = fetchFalso([{ cuerpo: '{}' }])
    expect(await llamar(fuera, {}, deps(f))).toMatchObject({ ok: false, fallo: 'jaula' })
    expect(llamadas).toHaveLength(0)
    await llamar(doble, {}, deps(f))
    expect(new URL(llamadas[0].url).host).toBe('api.mascotas.example')
  })
  it('clasifica los fallos y recorta lo que es demasiado largo', async () => {
    for (const [status, clase] of [[401, 'credencial'], [422, 'entrada'], [404, 'rechazo'], [503, 'servidor']] as const) {
      const { f } = fetchFalso([{ status, cuerpo: '{"error":"x"}' }])
      expect(await llamar(ops[0], {}, deps(f))).toMatchObject({ ok: false, fallo: clase })
    }
    const { f } = fetchFalso([{ cuerpo: 'x'.repeat(500) }])
    const r = await llamar(ops[0], {}, deps(f, { topeRespuesta: 100 }))
    expect(r.texto.length).toBeLessThan(200)
    expect(r.texto).toContain('recortado: 500')
  })
  it('red caída y plazo', async () => {
    const caida = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    expect(await llamar(ops[0], {}, deps(caida))).toMatchObject({ ok: false, fallo: 'red' })
    const lenta = ((_u: unknown, init: RequestInit) => new Promise((_r, no) => init.signal!.addEventListener('abort', () => no(new Error('abortado'))))) as unknown as typeof fetch
    expect(await llamar(ops[0], {}, deps(lenta, { plazoMs: 20 }))).toMatchObject({ ok: false, fallo: 'tiempo' })
  })
  it('capacidadesDeOpenApi: ids estables y ejecutar llama de verdad', async () => {
    const { f, llamadas } = fetchFalso([{ cuerpo: '[]' }])
    const caps = capacidadesDeOpenApi('mascotas', ops, deps(f))
    expect(caps.map((c) => c.id)).toEqual(['openapi:mascotas:listarMascotas', 'openapi:mascotas:crear_mascota', 'openapi:mascotas:get_mascotas_id', 'openapi:mascotas:borrarMascota'])
    expect((await caps[0].ejecutar({}, {})).ok).toBe(true)
    expect(llamadas).toHaveLength(1)
  })
})
