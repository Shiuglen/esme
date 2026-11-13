import { createHash, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { crearActualizar, type DatosGuardados, type EstadoActualizar, type Motor } from './actualizar'
import type { InfoFeed } from './decidir'
import { firmarManifiesto, idLlave, type Manifiesto } from './manifiesto'

const FARO = 'https://faro.esme.app'
const k = generateKeyPairSync('ed25519')
const PRIVADA = k.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const PUBLICA = k.publicKey.export({ type: 'spki', format: 'pem' }) as string
const OTRA = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const NOTAS = '- Cuentas para todos.'
const sha = (c: string) => Buffer.alloc(64, c).toString('base64')
const manifiesto = (m: Partial<Manifiesto> = {}): Manifiesto => ({
  formato: 'esme-version/1', producto: 'esme', canal: 'estable', version: '0.3.0', serie: 7, emitido: '2026-10-31T12:00:00.000Z',
  llave: idLlave(PUBLICA), notas_sha256: createHash('sha256').update(NOTAS).digest('hex'),
  ficheros: [{ nombre: 'Esme-0.3.0-x86_64.AppImage', sha512: sha('a'), sistema: 'linux-x64', tamano: 100 }], ...m,
})
const firmada = (m: Partial<Manifiesto> = {}, privada = PRIVADA) => { const f = firmarManifiesto(manifiesto(m), privada); return { manifiesto: f.texto, firma: f.firma, notas: NOTAS } }
const FEED: InfoFeed = { version: '0.3.0', files: [{ url: 'f/0.3.0/Esme-0.3.0-x86_64.AppImage', sha512: sha('a'), size: 100 }] }

type Pedido = { url: URL; cabeceras: Record<string, string> }
const json = (status: number, cuerpo?: unknown) => new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })

function montar(o: {
  respuesta?: () => Response | Promise<Response>; llaves?: string[]; faro?: string | null; token?: string | null; edicion?: 'esme' | 'esme-dev'
  canales?: { producto: string; canal: string }[] | null; motor?: Motor | null; taller?: number; guardado?: DatosGuardados; instalable?: boolean
  web?: string | null
} = {}) {
  const pedidos: Pedido[] = []
  const estados: EstadoActualizar[] = []
  let datos: DatosGuardados = o.guardado ?? {}
  const yo = o.canales === null ? null : { canales: o.canales ?? [{ producto: 'esme', canal: 'estable' }] }
  const http = (async (url: string, init?: RequestInit) => {
    pedidos.push({ url: new URL(url), cabeceras: (init?.headers ?? {}) as Record<string, string> })
    return (o.respuesta ?? (() => json(204)))()
  }) as unknown as typeof fetch
  const ctl = { taller: o.taller ?? 0, token: o.token === undefined ? null : o.token, yo, web: o.web ?? null }
  const act = crearActualizar({
    edicion: o.edicion ?? 'esme', version: '0.2.0', sistema: 'linux-x64', instalable: o.instalable ?? true,
    llaves: () => o.llaves ?? [PUBLICA], faro: () => (o.faro === undefined ? FARO : o.faro), http,
    token: async () => ctl.token, yo: () => ctl.yo, instalacion: () => '8c1f',
    guardado: { leer: () => datos, guardar: (d) => { datos = d } },
    motor: async () => (o.motor === undefined ? null : o.motor), taller: () => ctl.taller, ahora: () => 5_000,
    alCambiar: (e) => estados.push(e), porLaWeb: () => ctl.web,
  })
  return { act, pedidos, estados, ctl, datos: () => datos }
}
function motorFalso(info: InfoFeed | null = FEED) {
  const m = { buscados: [] as { url: string; cabeceras: Record<string, string> }[], descargas: 0, instalado: false, cabecerasDescarga: null as Record<string, string> | null }
  const motor: Motor = {
    async buscar(x) { m.buscados.push(x); return info },
    async descargar(x) { m.descargas++; m.cabecerasDescarga = x.cabeceras; x.alProgreso(0); x.alProgreso(50.4); x.alProgreso(100) },
    instalar() { m.instalado = true },
  }
  return { motor, m }
}

describe('buscar una versión', () => {
  it('sin la llave de versiones, las actualizaciones están apagadas y no se pregunta a nadie', async () => {
    const t = montar({ llaves: [] })
    expect((await t.act.buscar()).estado).toBe('sin-llave')
    expect(t.pedidos).toHaveLength(0)
  })
  it('sin Faro no hay a quién preguntar', async () => {
    expect((await montar({ faro: null }).act.buscar()).estado).toBe('sin-faro')
  })
  it('el canal estable se pregunta sin cuenta, como instalación anónima: id, versión y sistema', async () => {
    const t = montar({ canales: null })
    const e = await t.act.buscar()
    expect(e).toMatchObject({ estado: 'al-dia', canal: 'estable', actual: '0.2.0', comprobado: 5_000 })
    const p = t.pedidos[0]
    expect(p.url.pathname).toBe('/v1/actualizaciones/esme/estable')
    expect(Object.fromEntries(p.url.searchParams)).toEqual({ sistema: 'linux-x64', version: '0.2.0', instalacion: '8c1f' })
    expect(p.cabeceras['X-Esme-Instalacion']).toBe('8c1f')
    expect(p.cabeceras.Authorization).toBeUndefined()
  })
  it('con cuenta, el token va también', async () => {
    const t = montar({ token: 'acceso-1' })
    await t.act.buscar()
    expect(t.pedidos[0].cabeceras.Authorization).toBe('Bearer acceso-1')
  })
  it('una versión firmada se enseña con sus notas y su serie queda apuntada', async () => {
    const t = montar({ respuesta: () => json(200, firmada()) })
    expect(await t.act.buscar()).toMatchObject({ estado: 'disponible', version: '0.3.0', notas: NOTAS })
    expect(t.datos().series).toEqual({ 'esme/estable': 7 })
    expect(t.estados.map((e) => e.estado)).toEqual(['buscando', 'disponible'])
  })
  it('una versión que no firmó tu llave no se enseña: error con el porqué, y la serie no cambia', async () => {
    const t = montar({ respuesta: () => json(200, firmada({}, OTRA)) })
    expect(await t.act.buscar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/firma/) })
    expect(t.datos().series).toBeUndefined()
  })
  it('una serie anterior a la aceptada tampoco', async () => {
    const t = montar({ respuesta: () => json(200, firmada()), guardado: { series: { 'esme/estable': 9 } } })
    expect(await t.act.buscar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/serie/) })
  })
  it('si lo que ofrece no es más nuevo, estás al día', async () => {
    const t = montar({ respuesta: () => json(200, firmada({ version: '0.2.0' })) })
    expect(await t.act.buscar()).toMatchObject({ estado: 'al-dia', nota: expect.stringMatching(/hacia atrás/) })
  })
  it('lo que dice el Faro cuando no te deja, o cuando no se llega', async () => {
    expect(await montar({ respuesta: () => json(403, { error: 'canal_no_permitido' }) }).act.buscar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/no ve el canal/) })
    expect(await montar({ respuesta: () => json(401, { error: 'sin_cuenta' }) }).act.buscar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/Entra/) })
    expect(await montar({ respuesta: () => { throw new Error('ENOTFOUND') } }).act.buscar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/No se llega al Faro/) })
  })
})

describe('los canales', () => {
  it('la normal: estable; beta solo si tu cuenta lo ve', () => {
    expect(montar({ canales: null }).act.canal()).toEqual({ canal: 'estable', canales: ['estable'] })
    const probador = montar({ canales: [{ producto: 'esme', canal: 'estable' }, { producto: 'esme', canal: 'beta' }] })
    expect(probador.act.canal()).toEqual({ canal: 'estable', canales: ['estable', 'beta'] })
  })
  it('elegir beta sin poder no se deja; pudiendo, se guarda y se vuelve a buscar en beta con tu token', async () => {
    const usuario = montar()
    expect(await usuario.act.ponerCanal('beta')).toMatchObject({ ok: false })
    const t = montar({ token: 'acceso-1', canales: [{ producto: 'esme', canal: 'beta' }] })
    expect(await t.act.ponerCanal('beta')).toMatchObject({ ok: true })
    expect(t.datos().canal).toBe('beta')
    await new Promise((r) => setTimeout(r, 0))
    expect(t.pedidos.at(-1)?.url.pathname).toBe('/v1/actualizaciones/esme/beta')
    expect(t.pedidos.at(-1)?.cabeceras.Authorization).toBe('Bearer acceso-1')
  })
  it('beta exige cuenta: sin token no se pregunta', async () => {
    const t = montar({ guardado: { canal: 'beta' }, canales: [{ producto: 'esme', canal: 'beta' }] })
    expect(await t.act.buscar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/Entra con tu cuenta/) })
    expect(t.pedidos).toHaveLength(0)
  })
  it('si tu cuenta deja de ver beta (o sales), vuelves a estable', () => {
    const t = montar({ guardado: { canal: 'beta' }, canales: [{ producto: 'esme', canal: 'beta' }] })
    expect(t.act.canal().canal).toBe('beta')
    t.ctl.yo = null
    expect(t.act.canal()).toEqual({ canal: 'estable', canales: ['estable'] })
  })
  it('Esme Dev escucha dev y nada más, siempre con cuenta', async () => {
    const t = montar({ edicion: 'esme-dev', token: 'acceso-1' })
    expect(t.act.canal()).toEqual({ canal: 'dev', canales: ['dev'] })
    await t.act.buscar()
    expect(t.pedidos[0].url.pathname).toBe('/v1/actualizaciones/esme-dev/dev')
    expect(await t.act.ponerCanal('estable')).toMatchObject({ ok: false })
  })
})

describe('descargar e instalar', () => {
  it('antes de descargar, el feed tiene que ser el manifiesto firmado; si no, no se descarga', async () => {
    const { motor, m } = motorFalso({ ...FEED, files: [{ ...FEED.files![0], sha512: sha('z') }] })
    const t = montar({ respuesta: () => json(200, firmada()), motor })
    await t.act.buscar()
    expect(await t.act.descargar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/sha512/) })
    expect(m.descargas).toBe(0)
  })
  it('descarga del feed de su producto y canal con la instalación y la cuenta, y queda lista', async () => {
    const { motor, m } = motorFalso()
    const t = montar({ respuesta: () => json(200, firmada()), motor, token: 'acceso-1' })
    await t.act.buscar()
    expect(await t.act.descargar()).toMatchObject({ estado: 'lista', version: '0.3.0', notas: NOTAS, taller: 0 })
    expect(m.buscados[0]).toEqual({ url: `${FARO}/v1/feed/esme/estable/`, cabeceras: { 'X-Esme-Instalacion': '8c1f', Authorization: 'Bearer acceso-1' } })
    expect(m.cabecerasDescarga).toEqual({ 'X-Esme-Instalacion': '8c1f', Authorization: 'Bearer acceso-1' })
    expect(t.estados.filter((e) => e.estado === 'descargando').map((e) => (e as { porcentaje: number }).porcentaje)).toEqual([0, 50, 100])
  })
  it('sin nada que descargar, no se descarga', async () => {
    const { motor, m } = motorFalso()
    const t = montar({ motor })
    expect((await t.act.descargar()).estado).toBe('al-dia')
    expect(m.buscados).toHaveLength(0)
  })
  it('desde el código no se instala: se dice y no se toca nada', async () => {
    const t = montar({ respuesta: () => json(200, firmada()), instalable: false })
    expect(await t.act.buscar()).toMatchObject({ estado: 'disponible', instalable: false })
    expect(await t.act.descargar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/código/) })
  })
  it('si esta instalación se actualiza desde la web (macOS sin firmar), se ofrece la web y no se descarga nada', async () => {
    const { motor, m } = motorFalso()
    const t = montar({ respuesta: () => json(200, firmada()), motor, web: 'Sin firma de Apple: desde la web.' })
    expect(await t.act.buscar()).toMatchObject({ estado: 'disponible', version: '0.3.0', web: 'Sin firma de Apple: desde la web.' })
    expect(await t.act.descargar()).toMatchObject({ estado: 'disponible', web: 'Sin firma de Apple: desde la web.' })
    expect(m.buscados).toHaveLength(0)
    expect(m.descargas).toBe(0)
  })
  it('si se actualiza sola, el estado no habla de la web', async () => {
    const t = montar({ respuesta: () => json(200, firmada()) })
    expect(await t.act.buscar()).toMatchObject({ estado: 'disponible', web: null })
  })
  it('si esta instalación no puede actualizarse sola (no es un AppImage, por ejemplo), lo dice', async () => {
    const { motor } = motorFalso(null)
    const t = montar({ respuesta: () => json(200, firmada()), motor })
    await t.act.buscar()
    expect(await t.act.descargar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/no puede actualizarse sola/) })
  })
  it('si la descarga falla, lo dice', async () => {
    const motor: Motor = { buscar: async () => FEED, descargar: async () => { throw new Error('sha512 checksum mismatch') }, instalar() {} }
    const t = montar({ respuesta: () => json(200, firmada()), motor })
    await t.act.buscar()
    expect(await t.act.descargar()).toMatchObject({ estado: 'error', motivo: expect.stringMatching(/mismatch/) })
  })
  it('nunca se instala con tareas del Taller en marcha; el estado lo dice', async () => {
    const { motor, m } = motorFalso()
    const t = montar({ respuesta: () => json(200, firmada()), motor, taller: 2 })
    await t.act.buscar(); await t.act.descargar()
    expect(t.act.instalar()).toMatchObject({ ok: false, error: expect.stringMatching(/2 tareas/) })
    expect(m.instalado).toBe(false)
    expect(t.act.estado()).toMatchObject({ estado: 'lista', taller: 2 })
    t.ctl.taller = 0
    expect(t.act.instalar()).toEqual({ ok: true })
    expect(m.instalado).toBe(true)
  })
  it('sin una versión lista, instalar no hace nada', () => {
    const { motor, m } = motorFalso()
    expect(montar({ motor }).act.instalar()).toMatchObject({ ok: false })
    expect(m.instalado).toBe(false)
  })
  it('lista, una comprobación nueva no la pisa', async () => {
    const { motor } = motorFalso()
    const t = montar({ respuesta: () => json(200, firmada()), motor })
    await t.act.buscar(); await t.act.descargar()
    expect((await t.act.buscar()).estado).toBe('lista')
  })
})
