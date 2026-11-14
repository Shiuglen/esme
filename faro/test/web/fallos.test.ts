// El informe de fallos (fallos/fallos.ts): lo que la app manda cuando algo falla, sin cuenta y sin que un informe se
// pierda por una sesión caducada; el freno que detiene una tirada cuando la versión nueva tumba a quien la recibe; lo
// que ve el creador en el panel; y que los fallos de una persona salen con sus datos y se van con su cuenta.
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { crearLlave } from '../../src/cuentas/llaves-api.ts'
import { crearSesionDispositivo } from '../../src/cuentas/sesiones.ts'
import { emitirAcceso } from '../../src/cuentas/tokens.ts'
import { crearCreador, obtenerOCrear, porCorreo } from '../../src/cuentas/usuarios.ts'
import { ejecutar, migrar, todos, uno } from '../../src/db/base.ts'
import { MIGRACIONES } from '../../src/db/esquema.ts'
import { limpiar } from '../../src/mantenimiento.ts'
import { firmarManifiesto, idLlave, sha256Hex, type Manifiesto } from '../../src/nucleo/manifiesto.ts'
import { porIdVersion } from '../../src/versiones/versiones.ts'
import { llaveDeVersiones, montar, type Faro } from '../ayuda.ts'

const HORA = 3_600_000
const DIA = 24 * HORA

type FalloPrueba = Record<string, unknown>
const fallo = (o: FalloPrueba = {}): FalloPrueba => ({
  huella: '0123456789abcdef', proceso: 'principal', tipo: 'excepcion', mensaje: 'TypeError: no se puede leer «x» de undefined',
  pila: 'TypeError: no se puede leer «x» de undefined\n    at abrir (main/index.js:10:3)\n    at main/index.js:20:1',
  veces: 1, primera: '2026-10-31T09:00:00.000Z', ultima: '2026-10-31T09:30:00.000Z', tras_actualizar: false, ...o,
})
const informe = (o: Record<string, unknown> = {}, fallos: FalloPrueba[] = [fallo()]) =>
  ({ formato: 'esme-fallos/1', producto: 'esme', version: '0.2.0', sistema: 'linux-x64', fallos, ...o })

/** Cada instalación desde su propia IP (como en la vida real), para no chocar con el límite por IP. */
const ipDe = (inst: string) => { const h = createHash('sha256').update(inst).digest(); return `10.${h[0]}.${h[1]}.${h[2]}` }

function enviar(f: Faro, cuerpo: unknown, o: { instalacion?: string | null; ip?: string; token?: string; crudo?: string } = {}) {
  const instalacion = o.instalacion === undefined ? 'a1b2c3d4e5f60718293a4b5c6d7e8f90' : o.instalacion
  const h: Record<string, string> = { 'content-type': 'application/json' }
  if (instalacion) h['x-esme-instalacion'] = instalacion
  if (o.token) h.authorization = `Bearer ${o.token}`
  return f.pedir('/v1/fallos', { method: 'POST', headers: h, body: o.crudo ?? JSON.stringify(cuerpo), ip: o.ip ?? (instalacion ? ipDe(instalacion) : '203.0.113.9') })
}

const filasFallos = (f: Faro) => todos<Record<string, unknown>>(f.ctx.db, 'select * from fallos order by huella, instalacion')

/** Un token de acceso de una Esme conectada (la sesión de dispositivo, como la deja el código de conectar). */
async function tokenDe(f: Faro, correo: string) {
  const { usuario } = obtenerOCrear(f.ctx, correo, { via: 'prueba' })
  const { sesion } = crearSesionDispositivo(f.ctx, usuario, { nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_portatil_01' })
  return { usuario, token: await emitirAcceso(f.ctx, usuario, sesion) }
}

describe('recibir un informe de fallos', () => {
  it('se guarda sin cuenta, y repetido suma las veces, se queda con la última fecha y el último texto', async () => {
    const f = montar()
    const r = await enviar(f, informe())
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, recibidos: 1 })
    const otra = await enviar(f, informe({}, [fallo({ veces: 3, mensaje: 'TypeError: otra vez', primera: '2026-10-31T08:00:00.000Z', ultima: '2026-10-31T09:45:00.000Z' })]))
    expect(otra.status).toBe(200)
    const [fila] = filasFallos(f)
    expect(fila).toMatchObject({ huella: '0123456789abcdef', producto: 'esme', version: '0.2.0', instalacion: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', usuario_id: null,
      sistema: 'linux-x64', proceso: 'principal', tipo: 'excepcion', mensaje: 'TypeError: otra vez', veces: 4,
      primera: Date.parse('2026-10-31T08:00:00.000Z'), ultima: Date.parse('2026-10-31T09:45:00.000Z'), tras_actualizar: 0 })
    expect(filasFallos(f)).toHaveLength(1)
  })

  it('el mismo fallo en otra versión o en otra instalación es otra fila', async () => {
    const f = montar()
    await enviar(f, informe())
    await enviar(f, informe({ version: '0.2.1' }))
    await enviar(f, informe(), { instalacion: 'ffffffffffffffffffffffffffffffff' })
    expect(filasFallos(f)).toHaveLength(3)
  })

  it('con un token que vale se apunta de quién es; con uno caducado o falso se guarda igual, sin nadie (nunca 401)', async () => {
    const f = montar()
    const { usuario, token } = await tokenDe(f, 'ana@ejemplo.com')
    expect((await enviar(f, informe({}, [fallo({ huella: 'aaaaaaaaaaaaaaaa' })]), { token })).status).toBe(200)
    expect((await enviar(f, informe({}, [fallo({ huella: 'bbbbbbbbbbbbbbbb' })]), { token: 'esto.no.vale' })).status).toBe(200)
    f.avanzar(HORA)
    expect((await enviar(f, informe({}, [fallo({ huella: 'cccccccccccccccc' })]), { token })).status).toBe(200)
    expect(filasFallos(f).map((x) => [x.huella, x.usuario_id])).toEqual([
      ['aaaaaaaaaaaaaaaa', usuario.id], ['bbbbbbbbbbbbbbbb', null], ['cccccccccccccccc', null],
    ])
  })

  it('limpia otra vez lo que llega: sin invisibles ni NUL, el mensaje en una línea, la pila con sus saltos', async () => {
    const f = montar()
    const r = await enviar(f, informe({}, [fallo({ mensaje: 'Error:‮ etirw\u0000 en\ndos líneas​', pila: 'Error\r\n    at a (x.js:1:1)\u0000\n‮    at b (y.js:2:2)\u0007' })]))
    expect(r.status).toBe(200)
    const [fila] = filasFallos(f)
    expect(fila.mensaje).toBe('Error: etirw en dos líneas')
    expect(fila.pila).toBe('Error\n    at a (x.js:1:1)\n    at b (y.js:2:2)')
  })

  it('una fecha del futuro (un reloj adelantado) se queda en la de llegada', async () => {
    const f = montar()
    await enviar(f, informe({}, [fallo({ primera: '2030-01-01T00:00:00.000Z', ultima: '2030-01-02T00:00:00.000Z' })]))
    const [fila] = filasFallos(f)
    expect(fila.ultima).toBe(f.ahora)
    expect(fila.primera).toBe(f.ahora)
  })

  it('rechaza con 400 todo lo que no es exactamente el formato, y dice por qué', async () => {
    const f = montar()
    const malos: [string, unknown][] = [
      ['no es un objeto', [informe()]],
      ['otro formato', informe({ formato: 'esme-fallos/2' })],
      ['producto desconocido', informe({ producto: 'otra-app' })],
      ['versión que no se lee', informe({ version: 'la buena' })],
      ['versión demasiado larga', informe({ version: `1.0.0-${'a'.repeat(40)}` })],
      ['sistema desconocido', informe({ sistema: 'amiga-68k' })],
      ['campo de más', informe({ extra: 1 })],
      ['sin fallos', informe({}, [])],
      ['fallos que no son lista', informe({ fallos: {} })],
      ['más de 20', informe({}, Array.from({ length: 21 }, (_, i) => fallo({ huella: i.toString(16).padStart(16, '0') })))],
      ['huella que no es de 16 hex', informe({}, [fallo({ huella: 'ABCDEF0123456789' })])],
      ['proceso desconocido', informe({}, [fallo({ proceso: 'kernel' })])],
      ['tipo desconocido', informe({}, [fallo({ tipo: 'misterio' })])],
      ['mensaje vacío', informe({}, [fallo({ mensaje: '   ' })])],
      ['mensaje que solo son invisibles', informe({}, [fallo({ mensaje: '​‮' })])],
      ['mensaje que no es texto', informe({}, [fallo({ mensaje: 42 })])],
      ['mensaje de más de 500', informe({}, [fallo({ mensaje: 'x'.repeat(501) })])],
      ['pila de más de 4000', informe({}, [fallo({ pila: 'x'.repeat(4001) })])],
      ['veces 0', informe({}, [fallo({ veces: 0 })])],
      ['veces con decimales', informe({}, [fallo({ veces: 1.5 })])],
      ['veces de más', informe({}, [fallo({ veces: 100_001 })])],
      ['fecha que no se lee', informe({}, [fallo({ primera: 'ayer' })])],
      ['primera después de la última', informe({}, [fallo({ primera: '2026-10-31T10:00:00.000Z', ultima: '2026-10-31T09:00:00.000Z' })])],
      ['tras_actualizar que no es sí o no', informe({}, [fallo({ tras_actualizar: 'sí' })])],
      ['campo de más en un fallo', informe({}, [fallo({ captura: 'base64…' })])],
      ['un fallo que no es un objeto', informe({}, ['explotó'] as unknown as FalloPrueba[])],
    ]
    for (const [por, cuerpo] of malos) {
      const r = await enviar(f, cuerpo)
      expect(r.status, por).toBe(400)
      expect((await r.json() as { mensaje: string }).mensaje, por).toBeTruthy()
    }
    expect((await enviar(f, null, { crudo: '{roto' })).status).toBe(400)
    expect(filasFallos(f)).toHaveLength(0)
  })

  it('sin la cabecera de la instalación, o con una que no vale, no entra', async () => {
    const f = montar()
    expect((await enviar(f, informe(), { instalacion: null })).status).toBe(400)
    expect((await enviar(f, informe(), { instalacion: 'mal' })).status).toBe(400)
    expect((await enviar(f, informe(), { instalacion: '../../etc/passwd' })).status).toBe(400)
  })

  it('más de 64 KiB es 413, aunque el resto del Faro acepte más', async () => {
    const f = montar()
    const grande = informe({}, Array.from({ length: 20 }, (_, i) => fallo({ huella: i.toString(16).padStart(16, '0'), pila: 'y'.repeat(4000) })))
    expect(JSON.stringify(grande).length).toBeGreaterThan(64 * 1024)
    expect((await enviar(f, grande)).status).toBe(413)
    expect(filasFallos(f)).toHaveLength(0)
  })

  it('30 informes por hora por instalación: el 31 es 429 con Retry-After, y a la hora vuelve a caber', async () => {
    const f = montar()
    for (let i = 0; i < 30; i++) expect((await enviar(f, informe())).status).toBe(200)
    const r = await enviar(f, informe())
    expect(r.status).toBe(429)
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(3600)
    // Otra instalación sigue pudiendo.
    expect((await enviar(f, informe(), { instalacion: 'ffffffffffffffffffffffffffffffff' })).status).toBe(200)
    f.avanzar(HORA + 1)
    expect((await enviar(f, informe())).status).toBe(200)
  })

  it('120 por hora desde una IP, aunque cada vez diga ser otra instalación', async () => {
    const f = montar()
    const ip = '198.51.100.77'
    for (let i = 0; i < 120; i++) expect((await enviar(f, informe(), { instalacion: i.toString(16).padStart(32, '0'), ip })).status).toBe(200)
    expect((await enviar(f, informe(), { instalacion: 'f'.repeat(32), ip })).status).toBe(429)
  })
})

// ——— El freno ———

const instalador = (texto: string) => Buffer.from(texto.repeat(2000))
const sha512 = (b: Buffer) => createHash('sha512').update(b).digest('base64')

/** Publica la versión por la API, como el script: firmada, con sus ficheros y su tirada. */
async function publicar(f: Faro, llaves: { privada: string; publica: string }, llave: string, o: { version: string; serie: number; porcentaje: number; mac?: string[] }) {
  const datos: Record<string, ReturnType<typeof instalador>> = { [`Esme-${o.version}.AppImage`]: instalador(`linux ${o.version} `), [`Esme-${o.version}.exe`]: instalador(`windows ${o.version} `) }
  for (const n of o.mac ?? []) datos[n] = instalador(`mac ${n} `)
  const notas = `- Novedades de la ${o.version}`
  const m: Manifiesto = {
    formato: 'esme-version/1', producto: 'esme', canal: 'estable', version: o.version, serie: o.serie, emitido: new Date(f.ahora).toISOString(),
    llave: idLlave(llaves.publica), notas_sha256: sha256Hex(notas),
    ficheros: [
      { nombre: `Esme-${o.version}.AppImage`, sistema: 'linux-x64', sha512: sha512(datos[`Esme-${o.version}.AppImage`]), tamano: datos[`Esme-${o.version}.AppImage`].length },
      { nombre: `Esme-${o.version}.exe`, sistema: 'win-x64', sha512: sha512(datos[`Esme-${o.version}.exe`]), tamano: datos[`Esme-${o.version}.exe`].length },
      ...(o.mac ?? []).map((n) => ({ nombre: n, sistema: (/arm64/.test(n) ? 'mac-arm64' : 'mac-x64') as 'mac-arm64' | 'mac-x64', sha512: sha512(datos[n]), tamano: datos[n].length })),
    ],
  }
  const { texto, firma } = firmarManifiesto(m, llaves.privada)
  const auth = { authorization: `Bearer ${llave}` }
  const r = await f.pedir('/v1/versiones', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ manifiesto: texto, firma, notas }) })
  const { id } = await r.json() as { id: string }
  for (const [nombre, cuerpo] of Object.entries(datos)) await f.pedir(`/v1/versiones/${id}/ficheros/${encodeURIComponent(nombre)}`, { method: 'PUT', headers: auth, body: cuerpo })
  expect((await f.pedir(`/v1/versiones/${id}/salida`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ porcentaje: o.porcentaje }) })).status).toBe(200)
  return { id, datos, manifiesto: m }
}

function conVersiones(env: Record<string, string> = {}) {
  const llaves = llaveDeVersiones()
  const f = montar({ config: { llavesVersiones: [llaves.publica] }, env })
  const { llave } = crearLlave(f.ctx, 'CI', null, null)
  crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
  return { f, llaves, llave }
}

/** La instalación pregunta por actualizaciones con esa versión: así cuenta como activa en ella. */
const activa = (f: Faro, inst: string, version: string) =>
  f.pedir(`/v1/actualizaciones/esme/estable?sistema=linux-x64&version=${version}&instalacion=${inst}`, { ip: ipDe(inst) })

const INST = ['1'.repeat(32), '2'.repeat(32), '3'.repeat(32), '4'.repeat(32)]

describe('el freno automático de una tirada', () => {
  it('al 10 %, si 2 de las 4 instalaciones que la tienen caen, se detiene sola, queda en el registro y avisa al creador', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST) expect((await activa(f, inst, '0.2.0')).status).toBe(204)
    // Una sola instalación con fallos: aún no (el mínimo es 2).
    expect((await enviar(f, informe({}, [fallo({ tipo: 'caida', proceso: 'nativo' })]), { instalacion: INST[0] })).status).toBe(200)
    expect(porIdVersion(f.ctx, id)!.estado).toBe('saliendo')
    // La segunda: 2 de 4 = 50 % ≥ 25 %.
    expect((await enviar(f, informe({}, [fallo({ tipo: 'arranque', tras_actualizar: true })]), { instalacion: INST[1] })).status).toBe(200)
    expect(porIdVersion(f.ctx, id)!.estado).toBe('detenida')
    const reg = uno<{ evento: string; actor_id: string; datos: string }>(f.ctx.db, `select * from registro where evento = 'version_frenada'`)!
    expect(reg.actor_id).toBe('freno-automatico')
    expect(JSON.parse(reg.datos)).toMatchObject({ id, version: '0.2.0', canal: 'estable', con_fallos: 2, activas: 4 })
    const correo = f.cartero.buzon.find((c) => c.para === 'usuario@ejemplo.com' && /0\.2\.0/.test(c.asunto))
    expect(correo?.texto).toMatch(/2 de 4/)
    // Detenida: quien no la tenía ya no la recibe.
    expect((await activa(f, 'nueva_instalacion_que_pregunta', '0.1.0')).status).toBe(204)
  })

  it('no toca una versión que ya salió entera', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 100 })
    for (const inst of INST) await activa(f, inst, '0.2.0')
    for (const inst of INST.slice(0, 3)) await enviar(f, informe(), { instalacion: inst })
    expect(porIdVersion(f.ctx, id)!.estado).toBe('completa')
  })

  it('los fallos leves (un cuelgue, una promesa, la ventana o el GPU) no frenan', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST) await activa(f, inst, '0.2.0')
    await enviar(f, informe({}, [fallo({ tipo: 'cuelgue', proceso: 'ventana' })]), { instalacion: INST[0] })
    await enviar(f, informe({}, [fallo({ tipo: 'promesa' })]), { instalacion: INST[1] })
    await enviar(f, informe({}, [fallo({ tipo: 'caida', proceso: 'gpu' })]), { instalacion: INST[2] })
    await enviar(f, informe({}, [fallo({ tipo: 'excepcion', proceso: 'ventana' })]), { instalacion: INST[3] })
    expect(porIdVersion(f.ctx, id)!.estado).toBe('saliendo')
  })

  it('los fallos de otra versión no frenan esta', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST) await activa(f, inst, '0.2.0')
    for (const inst of INST) await enviar(f, informe({ version: '0.1.0' }), { instalacion: inst })
    expect(porIdVersion(f.ctx, id)!.estado).toBe('saliendo')
  })

  it('pocas instalaciones con fallos entre muchas (2 de 10, el 20 %) no frenan', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    const diez = Array.from({ length: 10 }, (_, i) => String(i).repeat(32).slice(0, 32))
    for (const inst of diez) await activa(f, inst, '0.2.0')
    for (const inst of diez.slice(0, 2)) await enviar(f, informe(), { instalacion: inst })
    expect(porIdVersion(f.ctx, id)!.estado).toBe('saliendo')
  })

  it('lo de hace más de 48 horas ya no cuenta para frenar', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST) await activa(f, inst, '0.2.0')
    await enviar(f, informe(), { instalacion: INST[0] })
    f.avanzar(49 * HORA)
    for (const inst of INST) await activa(f, inst, '0.2.0')
    await enviar(f, informe({}, [fallo({ ultima: new Date(f.ahora).toISOString() })]), { instalacion: INST[1] })
    expect(porIdVersion(f.ctx, id)!.estado).toBe('saliendo')
  })

  it('una instalación que cae antes de preguntar por actualizaciones también cuenta como activa', async () => {
    const { f, llaves, llave } = conVersiones()
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    // Nadie ha preguntado con la 0.2.0: las dos que caen son 2 de 2.
    for (const inst of INST.slice(0, 2)) await enviar(f, informe({}, [fallo({ tipo: 'arranque' })]), { instalacion: inst })
    expect(porIdVersion(f.ctx, id)!.estado).toBe('detenida')
  })

  it('con FARO_FRENO_MINIMO=0 no frena nunca', async () => {
    const { f, llaves, llave } = conVersiones({ FARO_FRENO_MINIMO: '0' })
    const { id } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST) { await activa(f, inst, '0.2.0'); await enviar(f, informe(), { instalacion: inst }) }
    expect(porIdVersion(f.ctx, id)!.estado).toBe('saliendo')
  })
})

// ——— El panel ———

async function conCreador(f: Faro) {
  if (!porCorreo(f.ctx, 'usuario@ejemplo.com')) crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
  const operador = f.navegador('198.51.100.1')
  await operador.entrarConCodigo(f, 'usuario@ejemplo.com')
  return operador
}

const sinEtiquetas = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

describe('los fallos en el panel del creador', () => {
  it('agrupados por huella: veces, instalaciones, versiones y sistemas, el último mensaje y la pila', async () => {
    const f = montar()
    const operador = await conCreador(f)
    await enviar(f, informe({}, [fallo({ veces: 2 })]), { instalacion: INST[0] })
    await enviar(f, informe({ version: '0.2.1', sistema: 'win-x64' }, [fallo({ veces: 3, mensaje: 'TypeError: lo último' })]), { instalacion: INST[1] })
    await enviar(f, informe({}, [fallo({ huella: 'fedcba9876543210', proceso: 'cerebro', tipo: 'salida', mensaje: 'El cerebro salió con 1' })]), { instalacion: INST[2] })
    const r = await operador.get('/panel/fallos')
    expect(r.status).toBe(200)
    const t = sinEtiquetas(await r.text())
    expect(t).toContain('TypeError: lo último')
    expect(t).toMatch(/5 veces/)
    expect(t).toMatch(/2 instalaciones/)
    expect(t).toContain('0.2.0')
    expect(t).toContain('0.2.1')
    expect(t).toContain('Windows')
    expect(t).toContain('at abrir (main/index.js:10:3)')
    expect(t).toContain('El cerebro salió con 1')
    // Ni la instalación ni nada que diga quién es sale en la lista.
    expect(t).not.toContain(INST[0])
  })

  it('visto y resuelto se marcan desde el panel; sin el Origin del Faro, no', async () => {
    const f = montar()
    const operador = await conCreador(f)
    await enviar(f, informe())
    const estado = () => uno<{ estado: string }>(f.ctx.db, 'select estado from fallos_estado where huella = ?', '0123456789abcdef')?.estado
    expect(estado()).toBe('nuevo')
    expect((await operador.pedir('/panel/fallos/0123456789abcdef', { method: 'POST', body: new URLSearchParams({ estado: 'visto' }), headers: { 'content-type': 'application/x-www-form-urlencoded' }, origen: 'https://otra.web' })).status).toBe(403)
    expect(estado()).toBe('nuevo')
    expect((await operador.formulario('/panel/fallos/0123456789abcdef', { estado: 'visto' })).status).toBe(303)
    expect(estado()).toBe('visto')
    expect((await operador.formulario('/panel/fallos/0123456789abcdef', { estado: 'resuelto' })).status).toBe(303)
    expect(estado()).toBe('resuelto')
    // Un estado que no existe o una huella que no es una huella no cambian nada.
    await operador.formulario('/panel/fallos/0123456789abcdef', { estado: 'borrado' })
    expect(estado()).toBe('resuelto')
    expect((await operador.formulario('/panel/fallos/no-es-una-huella', { estado: 'visto' })).status).toBe(303)
  })

  it('un fallo resuelto que vuelve en una versión más nueva se reabre; en la misma, no', async () => {
    const f = montar()
    const operador = await conCreador(f)
    await enviar(f, informe())
    await operador.formulario('/panel/fallos/0123456789abcdef', { estado: 'resuelto' })
    await enviar(f, informe(), { instalacion: INST[0] })
    const estado = () => uno<{ estado: string }>(f.ctx.db, 'select estado from fallos_estado where huella = ?', '0123456789abcdef')?.estado
    expect(estado()).toBe('resuelto')
    await enviar(f, informe({ version: '0.2.1' }), { instalacion: INST[0] })
    expect(estado()).toBe('nuevo')
  })

  it('el panel es solo del creador', async () => {
    const f = montar()
    await conCreador(f)
    const ana = f.navegador('198.51.100.2')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await ana.get('/panel/fallos')).status).toBe(403)
    expect((await ana.formulario('/panel/fallos/0123456789abcdef', { estado: 'visto' })).status).toBe(403)
  })

  it('cada versión que sale dice cuántas instalaciones tienen fallos graves de las activas; las cifras, los fallos sin mirar', async () => {
    const { f, llaves, llave } = conVersiones({ FARO_FRENO_MINIMO: '0' })
    const operador = await conCreador(f)
    await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST) await activa(f, inst, '0.2.0')
    await enviar(f, informe(), { instalacion: INST[0] })
    const t = sinEtiquetas(await (await operador.get('/panel/versiones')).text())
    expect(t).toMatch(/1 de 4 instalaciones con fallos graves/)
    const cifras = sinEtiquetas(await (await operador.get('/panel')).text())
    expect(cifras).toMatch(/Fallos 1 sin mirar/)
  })

  it('el registro cuenta el freno con el Faro como autor', async () => {
    const { f, llaves, llave } = conVersiones()
    const operador = await conCreador(f)
    await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 10 })
    for (const inst of INST.slice(0, 2)) await enviar(f, informe(), { instalacion: inst })
    const t = sinEtiquetas(await (await operador.get('/panel/registro')).text())
    expect(t).toMatch(/Faro \(freno automático\)/)
    expect(t).toMatch(/Frenó la 0\.2\.0 \(estable\): 2 de 2 instalaciones con fallos graves/)
  })
})

// ——— Tus datos ———

describe('los fallos de una persona', () => {
  it('salen en «Exportar tus datos» y se borran con la cuenta', async () => {
    const f = montar()
    const { usuario, token } = await tokenDe(f, 'ana@ejemplo.com')
    await enviar(f, informe(), { token })
    await enviar(f, informe({}, [fallo({ huella: 'bbbbbbbbbbbbbbbb' })]))
    const ana = f.navegador('198.51.100.2')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const datos = await (await ana.get('/cuenta/exportar')).json() as { fallos: Record<string, unknown>[] }
    expect(datos.fallos).toEqual([expect.objectContaining({ version: '0.2.0', proceso: 'principal', tipo: 'excepcion', mensaje: fallo().mensaje, veces: 1 })])
    const borrar = await ana.formulario('/cuenta/borrar', { confirmar: 'ana@ejemplo.com' })
    expect(borrar.status).toBe(303)
    expect(todos(f.ctx.db, 'select * from fallos where usuario_id = ?', usuario.id)).toHaveLength(0)
    // Lo que llegó sin cuenta no era suyo: se queda.
    expect(filasFallos(f).map((x) => x.huella)).toEqual(['bbbbbbbbbbbbbbbb'])
  })
})

// ——— Lo que dura ———

describe('lo que se guarda de los fallos', () => {
  it('a los 180 días sin repetirse se borran, y con ellos su estado', async () => {
    const f = montar()
    await enviar(f, informe())
    f.avanzar(100 * DIA)
    await enviar(f, informe({}, [fallo({ huella: 'bbbbbbbbbbbbbbbb' })]))
    f.avanzar(81 * DIA)
    const r = limpiar(f.ctx)
    expect(r.fallos).toBe(1)
    expect(filasFallos(f).map((x) => x.huella)).toEqual(['bbbbbbbbbbbbbbbb'])
    expect(todos<{ huella: string }>(f.ctx.db, 'select huella from fallos_estado').map((x) => x.huella)).toEqual(['bbbbbbbbbbbbbbbb'])
  })
})

// ——— Un Faro que ya estaba en marcha ———

describe('un Faro con datos que se actualiza a esta versión', () => {
  it('la migración entra sobre lo que había, sin tocarlo, y lo nuevo funciona', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('pragma foreign_keys = on; create table esquema (version integer not null); insert into esquema (version) values (9)')
    for (const m of MIGRACIONES.slice(0, 9)) db.exec(m)
    db.exec(`insert into usuarios (id, correo, papel, creada_en) values ('u_operador', 'usuario@ejemplo.com', 'creador', 0);
      insert into versiones (id, producto, canal, version, serie, manifiesto, firma, estado, porcentaje, creada_en) values ('v_1', 'esme', 'estable', '0.1.1', 1, '{}', 'x', 'completa', 100, 0);
      insert into ficheros (version_id, nombre, sistema, sha512, tamano, recibido) values ('v_1', 'Esme-0.1.1.AppImage', 'linux-x64', 'abc', 10, 1);
      insert into instalaciones (id, producto, canal, version, sistema, primera_vez, ultima_vez) values ('i_1', 'esme', 'estable', '0.1.1', 'linux-x64', 0, 0);
      insert into opiniones (id, usuario_id, tipo, texto, creada_en) values ('o_1', 'u_operador', 'fallo', 'se cierra', 0)`)
    migrar(db)
    expect((db.prepare('select version from esquema').get() as { version: number }).version).toBe(MIGRACIONES.length)
    expect(db.prepare('select nombre, sha256 from ficheros').all()).toEqual([{ nombre: 'Esme-0.1.1.AppImage', sha256: null }])
    expect(db.prepare('select count(*) n from opiniones').get()).toEqual({ n: 1 })
    expect(db.prepare('select count(*) n from instalaciones').get()).toEqual({ n: 1 })
    db.exec(`insert into fallos (huella, producto, version, instalacion, usuario_id, sistema, proceso, tipo, mensaje, veces, primera, ultima, recibido_en)
      values ('0123456789abcdef', 'esme', '0.1.1', 'i_1', 'u_operador', 'linux-x64', 'principal', 'excepcion', 'x', 1, 0, 0, 0)`)
    expect(() => db.exec(`insert into fallos (huella, producto, version, instalacion, sistema, proceso, tipo, mensaje, veces, primera, ultima, recibido_en)
      values ('0123456789abcdef', 'esme', '0.1.1', 'i_2', 'linux-x64', 'kernel', 'excepcion', 'x', 1, 0, 0, 0)`)).toThrow()
    // Migrar otra vez no hace nada (cada migración, una sola vez).
    migrar(db)
    expect(db.prepare('select count(*) n from fallos').get()).toEqual({ n: 1 })
    db.close()
  })
})

// ——— Descargas ———

describe('la página de descargas', () => {
  it('dice cómo instalar en cada sistema, el aviso del sistema sin firma, el SHA-256 de cada fichero y que va firmada por Esme', async () => {
    const { f, llaves, llave } = conVersiones({ FARO_ESTABLE_PUBLICO: '1' })
    const { datos, manifiesto } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 100 })
    const html = await (await f.navegador().get('/descargas')).text()
    const t = sinEtiquetas(html)
    expect(t).toContain('chmod +x')
    expect(t).toContain('libfuse2')
    expect(t).toMatch(/Más información/)
    expect(t).toMatch(/Ejecutar de todas formas/)
    for (const [nombre, cuerpo] of Object.entries(datos)) {
      expect(t).toContain(nombre)
      expect(t).toContain(createHash('sha256').update(cuerpo).digest('hex'))
    }
    expect(t).toContain(`firmada por Esme con la llave ${manifiesto.llave}`)
    expect(t).toContain('sha256sum')
    expect(t).toContain('Get-FileHash')
    // Se calcula una vez y se guarda.
    expect(todos<{ sha256: string | null }>(f.ctx.db, 'select sha256 from ficheros').every((x) => /^[0-9a-f]{64}$/.test(x.sha256 ?? ''))).toBe(true)
  })

  it('con FARO_FIRMADOS, el aviso de SmartScreen desaparece desde esa versión; antes de ella, se queda', async () => {
    const { f, llaves, llave } = conVersiones({ FARO_ESTABLE_PUBLICO: '1', FARO_FIRMADOS: 'win-x64@0.3.0' })
    await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 100 })
    expect(sinEtiquetas(await (await f.navegador().get('/descargas')).text())).toMatch(/Ejecutar de todas formas/)
    await publicar(f, llaves, llave, { version: '0.3.0', serie: 2, porcentaje: 100 })
    const t = sinEtiquetas(await (await f.navegador().get('/descargas')).text())
    expect(t).toContain('0.3.0')
    expect(t).not.toMatch(/Ejecutar de todas formas/)
    expect(t).toMatch(/firma de Microsoft/)
    // Linux no tiene esa firma: sus pasos siguen.
    expect(t).toContain('chmod +x')
  })

  it('macOS compilado desde Linux sale en .zip: los pasos hablan del zip, no de una imagen .dmg que no existe', async () => {
    const { f, llaves, llave } = conVersiones({ FARO_ESTABLE_PUBLICO: '1' })
    await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 100, mac: ['Esme-0.2.0-arm64-mac.zip', 'Esme-0.2.0-x64-mac.zip'] })
    let t = sinEtiquetas(await (await f.navegador().get('/descargas')).text())
    expect(t).toContain('Esme-0.2.0-arm64-mac.zip')
    expect(t).toContain('Esme-0.2.0-x64-mac.zip')
    expect(t).toMatch(/Abre el \.zip/)
    expect(t).not.toMatch(/imagen \.dmg/)
    expect(t).toMatch(/Abrir igualmente/)
    expect(t).toContain('shasum -a 256')
    // Compilada en un Mac, con su .dmg: se dice el .dmg.
    await publicar(f, llaves, llave, { version: '0.3.0', serie: 2, porcentaje: 100, mac: ['Esme-0.3.0-arm64.dmg', 'Esme-0.3.0-arm64-mac.zip'] })
    t = sinEtiquetas(await (await f.navegador().get('/descargas')).text())
    expect(t).toMatch(/Abre la imagen \.dmg/)
  })

  it('una versión de antes de guardar el SHA-256 lo calcula al verla', async () => {
    const { f, llaves, llave } = conVersiones({ FARO_ESTABLE_PUBLICO: '1' })
    const { datos } = await publicar(f, llaves, llave, { version: '0.2.0', serie: 1, porcentaje: 100 })
    ejecutar(f.ctx.db, 'update ficheros set sha256 = null')
    const t = sinEtiquetas(await (await f.navegador().get('/descargas')).text())
    expect(t).toContain(createHash('sha256').update(datos['Esme-0.2.0.exe']).digest('hex'))
  })
})
