// Los nombres que pone una persona (sus passkeys, las llaves de publicar) salen luego dentro de frases: «Creó la llave
// de publicar «…»», en su actividad y en el registro del panel. Ya salían escapados (ningún <img> se ejecuta), pero un
// nombre con comillas «», con saltos o con caracteres invisibles (U+202E da la vuelta a lo que sigue) podía fingir
// otra frase: una acción donde hubo dos, o al revés. Y cambiar el nombre de una passkey no pedía el modo seguro ni
// dejaba rastro: con una cookie robada se podía disfrazar una passkey sin que nadie lo viera.
import { describe, expect, it } from 'vitest'
import { crearLlave } from '../../src/cuentas/llaves-api.ts'
import { contar } from '../../src/opiniones/opiniones.ts'
import { crearCreador, porCorreo } from '../../src/cuentas/usuarios.ts'
import { todos, uno } from '../../src/db/base.ts'
import { montar, Passkey, type Faro, type Navegador } from '../ayuda.ts'

/** Lo peor que se puede escribir en un nombre: un <img> (para el escapado), comillas «» que cierran la frase y abren
 *  otra, un salto de línea, uno de párrafo (U+2029), un control C1 (U+0085, U+009B), el que da la vuelta al texto
 *  (U+202E), uno de anchura cero (U+200B) y un aislante bidi (U+2066). */
const FINGIDO = '<img src=x onerror=alert(1)>» · Revocó la llave «CI\n \u0085\u009b‮​⁦'
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}«»]/u

/** Las filas de la tabla del registro, como texto: [cuándo, quién lo hizo, a quién, qué, IP]. */
const filas = (html: string) => [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
  .map((m) => [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()))
  .filter((f) => f.length)

/** Las líneas de «Actividad» en /cuenta. */
const actividad = (html: string) => [...html.slice(html.indexOf('id="actividad"')).matchAll(/<li><span>([\s\S]*?)<\/span>/g)].map((m) => m[1])

async function conCreador(f: Faro) {
  crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
  const operador = f.navegador('198.51.100.1')
  await operador.entrarConCodigo(f, 'usuario@ejemplo.com') // recién entrado: en modo seguro
  return { operador, idOperador: porCorreo(f.ctx, 'usuario@ejemplo.com')!.id }
}

/** Añade una passkey desde la cuenta y devuelve su id (la saca de la página, como un navegador). */
async function anadirPasskey(n: Navegador, p = new Passkey()) {
  const o = await (await n.json('/cuenta/passkeys/opciones')).json() as { opciones: { challenge: string; user: { id: string } }; ceremonia: string }
  expect((await n.json('/cuenta/passkeys', { ceremonia: o.ceremonia, respuesta: p.registrar(o.opciones) })).status).toBe(200)
  const html = await (await n.get('/cuenta')).text()
  return { p, id: html.match(/\/cuenta\/passkeys\/([\w-]+)\/nombre/)![1] }
}

const nombreDe = (f: Faro, id: string) => uno<{ nombre: string }>(f.ctx.db, 'select nombre from passkeys where id = ?', id)!.nombre
const renombradas = (f: Faro) => todos<{ usuario_id: string; actor_id: string; ip: string; datos: string }>(f.ctx.db, "select usuario_id, actor_id, ip, datos from registro where evento = 'passkey_renombrada' order by id")

describe('el nombre de una llave de publicar no finge otra frase', () => {
  it('desde el panel: sin comillas «», saltos ni invisibles, y la frase del registro es una sola', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    const html = await (await operador.formulario('/panel/llaves', { nombre: FINGIDO })).text()
    expect(html).toContain('faro_pub_') // se creó
    const { nombre } = uno<{ nombre: string }>(f.ctx.db, 'select nombre from llaves_api')!
    expect(nombre).not.toMatch(INVISIBLE)
    expect(nombre).toBe('<img src=x onerror=alert(1)> · Revocó la llave CI')

    const registro = await (await operador.get('/panel/registro?ver=todo&evento=llave_api_creada')).text()
    expect(registro).not.toContain('<img src=x')
    const [fila] = filas(registro)
    expect(fila[3]).toMatch(/^Creó la llave de publicar «[^«»]*»$/)
    expect(actividad(await (await operador.get('/cuenta')).text()).filter((t) => t.startsWith('Creaste la llave')))
      .toEqual([expect.stringMatching(/^Creaste la llave de publicar «[^«»]*»$/)])
  })

  it('desde la línea de órdenes también (crearLlave limpia el nombre, no solo la ruta)', () => {
    const f = montar()
    crearLlave(f.ctx, `  CI  de\r\nGitHub‮ «falsa» ${'x'.repeat(80)}`, null, null)
    const { nombre } = uno<{ nombre: string }>(f.ctx.db, 'select nombre from llaves_api')!
    expect(nombre).not.toMatch(INVISIBLE)
    expect(nombre.startsWith('CI de GitHub falsa xxx')).toBe(true)
    expect([...nombre].length).toBe(60)
    expect(JSON.parse(uno<{ datos: string }>(f.ctx.db, "select datos from registro where evento = 'llave_api_creada'")!.datos).nombre).toBe(nombre)
  })

  it('un nombre que solo tiene invisibles no crea la llave, y la página lo dice', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    const r = await operador.formulario('/panel/llaves', { nombre: '​‮\u0085 «»' })
    expect(r.headers.get('location')).toBe('/panel/llaves?aviso=nombre-vacio')
    expect(uno<{ n: number }>(f.ctx.db, 'select count(*) n from llaves_api')!.n).toBe(0)
    expect(await (await operador.get('/panel/llaves?aviso=nombre-vacio')).text()).toMatch(/Ese nombre se queda en blanco/)
  })
})

describe('cambiar el nombre de una passkey', () => {
  it('limpia el nombre, lo anota con el de antes y el de ahora, y la frase es una sola en la cuenta y en el panel', async () => {
    const f = montar()
    const { operador, idOperador } = await conCreador(f)
    const { id } = await anadirPasskey(operador)
    const antes = nombreDe(f, id)
    expect(antes).toBe('Chrome en Linux')

    expect((await operador.formulario(`/cuenta/passkeys/${id}/nombre`, { nombre: FINGIDO })).headers.get('location')).toBe('/cuenta?aviso=guardado#entrar')
    const ahora = nombreDe(f, id)
    expect(ahora).not.toMatch(INVISIBLE)
    expect(ahora).toBe('<img src=x onerror=alert(1)> · Revocó la llave CI')

    // En el registro, con quién, desde dónde, cuál, y el nombre de antes y el de ahora.
    expect(renombradas(f).map((e) => ({ ...e, datos: JSON.parse(e.datos) }))).toEqual([
      { usuario_id: idOperador, actor_id: idOperador, ip: '198.51.100.1', datos: { id, de: antes, a: ahora } },
    ])

    // En la actividad de la cuenta, una frase con sus dos nombres entre comillas, y nada sin escapar.
    const cuenta = await (await operador.get('/cuenta')).text()
    expect(cuenta).not.toContain('<img src=x')
    expect(actividad(cuenta).filter((t) => /nombre de la passkey/.test(t))).toEqual([
      expect.stringMatching(/^Cambiaste el nombre de la passkey «Chrome en Linux» a «[^«»]*»$/),
    ])

    // Es la cuenta de un creador: sale en lo delicado del panel, que abre por defecto.
    const fila = filas(await (await operador.get('/panel/registro')).text()).find((x) => /nombre de la passkey/.test(x[3] ?? ''))
    expect(fila).toBeDefined()
    expect(fila![3]).toMatch(/^Cambió el nombre de la passkey «Chrome en Linux» a «[^«»]*»$/)
    expect(fila![2]).toBe('usuario@ejemplo.com')
  })

  it('pide el modo seguro: con una cookie de hace más de 10 minutos no se cambia ni se anota nada', async () => {
    const f = montar()
    const ana = f.navegador()
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const { p, id } = await anadirPasskey(ana)
    f.avanzar(11 * 60_000)
    const r = await ana.formulario(`/cuenta/passkeys/${id}/nombre`, { nombre: 'La de Ana' })
    expect(r.status).toBe(303)
    expect(r.headers.get('location')).toMatch(/^\/reautenticar\?siguiente=/)
    expect(nombreDe(f, id)).toBe('Chrome en Linux')
    expect(renombradas(f)).toEqual([])

    // Vuelve al modo seguro con su passkey, y entonces sí.
    const o = await (await ana.json('/reautenticar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    expect((await ana.json('/reautenticar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones), siguiente: '/cuenta#entrar' })).status).toBe(200)
    expect((await ana.formulario(`/cuenta/passkeys/${id}/nombre`, { nombre: 'La de Ana' })).headers.get('location')).toBe('/cuenta?aviso=guardado#entrar')
    expect(nombreDe(f, id)).toBe('La de Ana')
    expect(renombradas(f).map((e) => JSON.parse(e.datos))).toEqual([{ id, de: 'Chrome en Linux', a: 'La de Ana' }])
  })

  it('un nombre que solo tiene invisibles no cambia nada y la página lo dice; el mismo nombre no se anota otra vez', async () => {
    const f = montar()
    const ana = f.navegador()
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const { id } = await anadirPasskey(ana)
    expect((await ana.formulario(`/cuenta/passkeys/${id}/nombre`, { nombre: '‮​  «» \u0085' })).headers.get('location')).toBe('/cuenta?aviso=nombre-vacio#entrar')
    expect(await (await ana.get('/cuenta?aviso=nombre-vacio')).text()).toMatch(/Ese nombre se queda en blanco/)
    expect((await ana.formulario(`/cuenta/passkeys/${id}/nombre`, { nombre: ' Chrome  en Linux ' })).headers.get('location')).toBe('/cuenta?aviso=guardado#entrar')
    expect(nombreDe(f, id)).toBe('Chrome en Linux')
    expect(renombradas(f)).toEqual([])
  })

  it('la passkey de otra cuenta no se renombra ni deja rastro en la otra cuenta', async () => {
    const f = montar()
    const ana = f.navegador('198.51.100.2')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const { id } = await anadirPasskey(ana)
    const beto = f.navegador('198.51.100.3')
    await beto.entrarConCodigo(f, 'beto@ejemplo.com')
    expect((await beto.formulario(`/cuenta/passkeys/${id}/nombre`, { nombre: 'Mía' })).headers.get('location')).toBe('/cuenta#entrar')
    expect(nombreDe(f, id)).toBe('Chrome en Linux')
    expect(renombradas(f)).toEqual([])
  })
})

// El nombre de la persona también sale en frases: en el panel («Operador cambió el papel de…»), en el buzón de opiniones y
// en las invitaciones. Llega de tres sitios: el perfil, el alta (lo que dice Google, GitHub o Apple, o crear-creador
// --nombre) y lo que la app cuenta de sí misma al mandar una opinión (versión, edición, sistema).
describe('el nombre de una persona no finge otra frase', () => {
  it('desde el perfil: sin comillas «», saltos ni invisibles', async () => {
    const f = montar()
    const { operador, idOperador } = await conCreador(f)
    expect((await operador.formulario('/cuenta/perfil', { nombre: FINGIDO })).status).toBe(303)
    const { nombre } = uno<{ nombre: string }>(f.ctx.db, 'select nombre from usuarios where id = ?', idOperador)!
    expect(nombre).not.toMatch(INVISIBLE)
    expect(nombre).toBe('<img src=x onerror=alert(1)> · Revocó la llave CI')
  })

  it('un nombre que solo tiene invisibles deja el de antes', async () => {
    const f = montar()
    const { operador, idOperador } = await conCreador(f)
    await operador.formulario('/cuenta/perfil', { nombre: '​‮\u0085 «»' })
    expect(uno<{ nombre: string }>(f.ctx.db, 'select nombre from usuarios where id = ?', idOperador)!.nombre).toBe('Operador')
  })

  it('en el alta (lo que dice el proveedor, o crear-creador --nombre): limpio, y si no queda nada, el principio del correo', () => {
    const f = montar()
    crearCreador(f.ctx, 'ana@ejemplo.com', `Ana‮nimda «jefa»\n${'y'.repeat(100)}`)
    const ana = porCorreo(f.ctx, 'ana@ejemplo.com')!.nombre
    expect(ana).not.toMatch(INVISIBLE)
    expect(ana.startsWith('Ananimda jefa yyy')).toBe(true)
    expect([...ana].length).toBe(80)
    crearCreador(f.ctx, 'beto@ejemplo.com', '​‮ «»')
    expect(porCorreo(f.ctx, 'beto@ejemplo.com')!.nombre).toBe('beto')
  })

  it('en una opinión: la versión, la edición y el sistema que manda la app salen limpios', () => {
    const f = montar()
    const { id } = contar(f.ctx, crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador').id,
      { tipo: 'fallo', texto: 'Se cierra', version: '0.2.0‮ «falsa»\u0085', edicion: 'Dev Estable', sistema: '​«Linux»' }) as { id: string }
    const o = uno<{ version: string; edicion: string; sistema: string }>(f.ctx.db, 'select version, edicion, sistema from opiniones where id = ?', id)!
    expect(o).toEqual({ version: '0.2.0 falsa', edicion: 'Dev Estable', sistema: 'Linux' })
  })
})
