import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { crearInfoFaro, enlaceDeEntrada, enlaceDelFaro, faroDe, FARO_POR_DEFECTO, guardarFaro, leerFaroGuardado, leerInfoFaro, validarFaro } from './faro'

describe('una dirección de Faro', () => {
  it('por internet, solo https', () => {
    expect(validarFaro('https://faro.esme.app')).toEqual({ ok: true, url: 'https://faro.esme.app' })
    expect(validarFaro('http://faro.esme.app').ok).toBe(false)
    expect(validarFaro('http://8.8.8.8:8787').ok).toBe(false)
  })
  it('sin cifrar, solo en tu máquina o en una red privada', () => {
    expect(validarFaro('http://localhost:8787')).toEqual({ ok: true, url: 'http://localhost:8787' })
    expect(validarFaro('http://127.0.0.1:8787').ok).toBe(true)
    expect(validarFaro('http://192.168.1.20:8787').ok).toBe(true)
    expect(validarFaro('http://100.101.1.2:8787').ok).toBe(true)
  })
  it('se limpia la barra final y se admite una ruta', () => {
    expect(validarFaro('  https://esme.app/faro/  ')).toEqual({ ok: true, url: 'https://esme.app/faro' })
  })
  it('sin usuario, consulta ni fragmento; y lo que no es una dirección, se dice', () => {
    expect(validarFaro('https://ana:secreto@faro.esme.app').ok).toBe(false)
    expect(validarFaro('https://faro.esme.app/?x=1').ok).toBe(false)
    expect(validarFaro('https://faro.esme.app/#a').ok).toBe(false)
    expect(validarFaro('ftp://faro.esme.app').ok).toBe(false)
    const r = validarFaro('faro')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.motivo).toMatch(/dirección/)
  })
})

describe('qué Faro usa esta Esme', () => {
  it('ESME_FARO manda; si no, la guardada; si no, la de serie', () => {
    expect(faroDe({ env: { ESME_FARO: 'https://a.esme.app' }, guardada: 'https://b.esme.app' })).toEqual({ url: 'https://a.esme.app', origen: 'entorno' })
    expect(faroDe({ env: {}, guardada: 'https://b.esme.app' })).toEqual({ url: 'https://b.esme.app', origen: 'ajustes' })
    expect(faroDe({ env: {}, guardada: null, porDefecto: 'https://c.esme.app' })).toEqual({ url: 'https://c.esme.app', origen: 'serie' })
  })
  it('la de serie es el Faro desplegado: por https y válida, así una Esme recién instalada sabe dónde preguntar', () => {
    expect(validarFaro(FARO_POR_DEFECTO)).toEqual({ ok: true, url: FARO_POR_DEFECTO })
    expect(FARO_POR_DEFECTO.startsWith('https://')).toBe(true)
    expect(faroDe({ env: {}, guardada: null })).toEqual({ url: FARO_POR_DEFECTO, origen: 'serie' })
    expect(faroDe({ env: {}, guardada: null, porDefecto: '' })).toEqual({ url: null, origen: 'ninguno' })
  })
  it('una dirección que no es segura no se usa, y se dice por qué', () => {
    const f = faroDe({ env: { ESME_FARO: 'http://faro.esme.app' }, guardada: 'https://b.esme.app' })
    expect(f).toMatchObject({ url: null, origen: 'entorno', aviso: expect.stringMatching(/https/) })
  })
})

describe('la dirección guardada', () => {
  it('vive en ajustes.json sin pisar lo demás, y se puede quitar', () => {
    const fichero = join(mkdtempSync(join(tmpdir(), 'esme-faro-')), 'ajustes.json')
    expect(leerFaroGuardado(fichero)).toBeNull()
    writeFileSync(fichero, JSON.stringify({ alCerrar: 'siempre' }))
    guardarFaro(fichero, 'https://faro.esme.app')
    expect(leerFaroGuardado(fichero)).toBe('https://faro.esme.app')
    expect(JSON.parse(readFileSync(fichero, 'utf8')).alCerrar).toBe('siempre')
    guardarFaro(fichero, null)
    expect(leerFaroGuardado(fichero)).toBeNull()
    expect(JSON.parse(readFileSync(fichero, 'utf8'))).toEqual({ alCerrar: 'siempre' })
  })
})

describe('los enlaces a la web del Faro', () => {
  it('solo a sus páginas conocidas, en el mismo Faro', () => {
    expect(enlaceDelFaro('https://faro.esme.app', 'cuenta')).toBe('https://faro.esme.app/cuenta')
    expect(enlaceDelFaro('https://faro.esme.app', 'sesiones')).toBe('https://faro.esme.app/cuenta#sesiones')
    expect(enlaceDelFaro('https://faro.esme.app', 'descargas')).toBe('https://faro.esme.app/descargas')
    expect(enlaceDelFaro('https://faro.esme.app', 'otra' as never)).toBeNull()
  })
})

describe('lo que el Faro cuenta de sí mismo (/v1/faro)', () => {
  it('se queda con las entradas que la app conoce, en su orden y sin repetir', () => {
    expect(leerInfoFaro({ nombre: 'Esme', cuentaObligatoria: false, entradas: ['passkey', 'github', 'correo', 'google', 'google', 'facebook', 7] }))
      .toEqual({ obligatoria: false, entradas: ['google', 'github', 'correo', 'passkey'] })
  })
  it('es obligatoria solo si el Faro dice true, no algo que se le parezca', () => {
    expect(leerInfoFaro({ cuentaObligatoria: true, entradas: ['correo'] })?.obligatoria).toBe(true)
    for (const raro of ['true', 1, 'si', null]) expect(leerInfoFaro({ cuentaObligatoria: raro, entradas: ['correo'] })?.obligatoria).toBe(false)
  })
  it('sin ninguna entrada que conozca, queda el correo: con el código del navegador siempre se puede entrar', () => {
    expect(leerInfoFaro({ entradas: ['facebook'] })).toEqual({ obligatoria: false, entradas: ['correo'] })
    expect(leerInfoFaro({})).toEqual({ obligatoria: false, entradas: ['correo'] })
  })
  it('lo que no es un objeto no vale', () => {
    for (const raro of [null, 'hola', 3, ['correo']]) expect(leerInfoFaro(raro)).toBeNull()
  })
})

describe('el enlace de cada entrada', () => {
  const FARO = 'https://faro.esme.app'
  const PAGINA = `${FARO}/conectar?codigo=BCDF-GHJK`
  it('con Google, Apple o GitHub va derecho a esa entrada y vuelve a la página del código', () => {
    for (const p of ['google', 'apple', 'github']) {
      expect(enlaceDeEntrada(FARO, PAGINA, p)).toBe(`${FARO}/entrar/${p}?siguiente=%2Fconectar%3Fcodigo%3DBCDF-GHJK`)
    }
  })
  it('con el correo, una passkey o sin decir, la página del código (el Faro pide entrar allí si hace falta)', () => {
    for (const con of ['correo', 'passkey', undefined, null]) expect(enlaceDeEntrada(FARO, PAGINA, con)).toBe(PAGINA)
  })
  it('lo que no es un proveedor de la lista no compone nada', () => {
    for (const con of ['facebook', '../panel', 'google/x', 'GOOGLE', { p: 'google' }]) expect(enlaceDeEntrada(FARO, PAGINA, con)).toBe(PAGINA)
  })
  it('si la página del código no es de este Faro, se abre tal cual: no se arma un enlace a otro sitio', () => {
    expect(enlaceDeEntrada(FARO, 'https://otro.esme.app/conectar?codigo=X', 'google')).toBe('https://otro.esme.app/conectar?codigo=X')
    expect(enlaceDeEntrada(FARO, `${FARO}.malo.com/conectar?codigo=X`, 'google')).toBe(`${FARO}.malo.com/conectar?codigo=X`)
  })
  it('con el Faro en una ruta, la vuelta es la página de dentro del Faro', () => {
    const f = 'https://esme.app/faro'
    expect(enlaceDeEntrada(f, `${f}/conectar?codigo=X`, 'apple')).toBe(`${f}/entrar/apple?siguiente=%2Fconectar%3Fcodigo%3DX`)
  })
  it('una vuelta que el Faro no aceptaría (con espacios, o demasiado larga) no se compone', () => {
    expect(enlaceDeEntrada(FARO, `${FARO}/conectar?codigo=A B`, 'google')).toBe(`${FARO}/conectar?codigo=A B`)
    const larga = `${FARO}/conectar?codigo=${'X'.repeat(300)}`
    expect(enlaceDeEntrada(FARO, larga, 'google')).toBe(larga)
  })
})

describe('preguntar al Faro cómo se entra', () => {
  const FARO = 'https://faro.esme.app'
  const respuesta = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
  it('pregunta a /v1/faro y se acuerda cinco minutos', async () => {
    let ahora = 0
    const http = vi.fn(async () => respuesta({ cuentaObligatoria: false, entradas: ['google', 'correo'] }))
    const info = crearInfoFaro({ http: http as unknown as typeof fetch, ahora: () => ahora })
    expect(await info(FARO)).toEqual({ obligatoria: false, entradas: ['google', 'correo'] })
    expect(http).toHaveBeenCalledWith(`${FARO}/v1/faro`, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    ahora = 4 * 60_000
    await info(FARO)
    expect(http).toHaveBeenCalledTimes(1)
    ahora = 5 * 60_000 + 1
    await info(FARO)
    expect(http).toHaveBeenCalledTimes(2)
  })
  it('con otro Faro vuelve a preguntar', async () => {
    const http = vi.fn(async (_u: string) => respuesta({ entradas: ['correo'] }))
    const info = crearInfoFaro({ http: http as unknown as typeof fetch, ahora: () => 0 })
    await info(FARO); await info('https://otro.esme.app')
    expect(http.mock.calls.map((c) => c[0])).toEqual([`${FARO}/v1/faro`, 'https://otro.esme.app/v1/faro'])
  })
  it('sin Faro, sin red o con una respuesta rara: null, y nada se bloquea', async () => {
    const sinRed = crearInfoFaro({ http: (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch, ahora: () => 0 })
    expect(await sinRed(FARO)).toBeNull()
    expect(await sinRed(null)).toBeNull()
    const mal = crearInfoFaro({ http: (async () => respuesta({ error: 'x' }, 500)) as unknown as typeof fetch, ahora: () => 0 })
    expect(await mal(FARO)).toBeNull()
    const html = crearInfoFaro({ http: (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch, ahora: () => 0 })
    expect(await html(FARO)).toBeNull()
  })
  it('un fallo se recuerda menos: a los treinta segundos vuelve a probar', async () => {
    let ahora = 0, n = 0
    const http = vi.fn(async () => { n++; if (n === 1) throw new TypeError('fetch failed'); return respuesta({ entradas: ['correo'] }) })
    const info = crearInfoFaro({ http: http as unknown as typeof fetch, ahora: () => ahora })
    expect(await info(FARO)).toBeNull()
    ahora = 10_000
    expect(await info(FARO)).toBeNull()
    expect(http).toHaveBeenCalledTimes(1)
    ahora = 30_001
    expect(await info(FARO)).toEqual({ obligatoria: false, entradas: ['correo'] })
  })
  it('no espera más de cuatro segundos', async () => {
    vi.useFakeTimers()
    try {
      const http = (async (_u: string, init: RequestInit) => new Promise<Response>((_r, rechazar) => init.signal!.addEventListener('abort', () => rechazar(init.signal!.reason)))) as unknown as typeof fetch
      const info = crearInfoFaro({ http, ahora: () => 0 })
      const p = info(FARO)
      await vi.advanceTimersByTimeAsync(4000)
      expect(await p).toBeNull()
    } finally { vi.useRealTimers() }
  })
})
