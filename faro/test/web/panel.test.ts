// El registro del panel: quién lo hizo y a quién le pasó (dos columnas, no una), el modo seguro que deja rastro, lo
// delicado que el ruido no puede tapar, y las páginas y el filtro por evento para llegar a todo lo demás.
import { describe, expect, it } from 'vitest'
import { crearLlave } from '../../src/cuentas/llaves-api.ts'
import { ACTOR_LINEA, anotar } from '../../src/cuentas/registro.ts'
import { cambiarEstado, cambiarPapel, crearCreador, porCorreo } from '../../src/cuentas/usuarios.ts'
import { DatabaseSync } from 'node:sqlite'
import { ejecutar, migrar, todos } from '../../src/db/base.ts'
import { MIGRACIONES } from '../../src/db/esquema.ts'
import { montar, Passkey, URL_FARO, type Faro } from '../ayuda.ts'

/** Las filas de la tabla del registro, como texto: [cuándo, quién lo hizo, a quién, qué, IP]. */
const filas = (html: string) => [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
  .map((m) => [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()))
  .filter((f) => f.length)

const eventos = (f: Faro, usuario: string) =>
  todos<{ evento: string; actor_id: string | null; datos: string }>(f.ctx.db, 'select evento, actor_id, datos from registro where usuario_id = ? order by id', usuario)

async function conCreador(f: Faro) {
  crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
  const operador = f.navegador('198.51.100.1')
  await operador.entrarConCodigo(f, 'usuario@ejemplo.com')
  const ana = f.navegador('198.51.100.2')
  await ana.entrarConCodigo(f, 'ana@ejemplo.com')
  return { operador, ana, idOperador: porCorreo(f.ctx, 'usuario@ejemplo.com')!.id, idAna: porCorreo(f.ctx, 'ana@ejemplo.com')!.id }
}

/** Una versión ya publicada entera (la firma no importa aquí: solo se mira quién la mueve). */
function version(f: Faro, id = 'v_prueba') {
  ejecutar(f.ctx.db, `insert into versiones (id, producto, canal, version, serie, manifiesto, firma, estado, porcentaje, autor, creada_en)
    values (?, 'esme', 'estable', '0.2.0', 1, '{}', 'x', 'completa', 100, 'llave:a_x', ?)`, id, f.ahora)
  return id
}

describe('el registro dice quién lo hizo y a quién', () => {
  it('un cambio de papel hecho por el creador sale con el creador como autor y la persona como afectada', async () => {
    const f = montar()
    const { operador, idAna } = await conCreador(f)
    expect((await operador.formulario(`/panel/personas/${idAna}`, { papel: 'equipo' })).status).toBe(303)
    const fila = filas(await (await operador.get('/panel/registro?ver=todo')).text()).find((x) => /Equipo/.test(x[3] ?? ''))
    expect(fila).toBeDefined()
    expect(fila!.slice(1)).toEqual(['usuario@ejemplo.com', 'ana@ejemplo.com', expect.stringMatching(/Equipo/), '198.51.100.1'])
  })

  it('las versiones movidas desde el panel llevan el correo del creador; las de una llave, qué llave', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    const id = version(f)
    const { id: idLlave, llave } = crearLlave(f.ctx, 'CI de GitHub', null, null)
    const r = await f.pedir(`/v1/versiones/${id}/detener`, { method: 'POST', headers: { authorization: `Bearer ${llave}` } })
    expect(r.status).toBe(200)
    expect((await operador.formulario(`/panel/versiones/${id}/retirar`, {})).headers.get('location')).toBe('/panel/versiones?aviso=cambiado')
    const lista = filas(await (await operador.get('/panel/registro?ver=todo')).text())
    const detenida = lista.find((x) => /detuvo|detenida/i.test(x[3] ?? ''))!
    const retirada = lista.find((x) => /retir/i.test(x[3] ?? ''))!
    expect(detenida[1]).toContain('CI de GitHub')
    expect(detenida[1]).toContain(idLlave)
    expect(retirada[1]).toBe('usuario@ejemplo.com')
    expect(retirada[3]).toContain('0.2.0')
  })
})

describe('el modo seguro deja rastro', () => {
  it('volver a demostrar quién eres se anota, bien o mal, y lo del creador sale en lo delicado', async () => {
    const f = montar()
    const { operador, idOperador } = await conCreador(f)
    f.avanzar(11 * 60_000)
    // Pedir las opciones de la passkey no es un intento: no se anota.
    expect((await operador.json('/reautenticar/passkey/opciones')).status).toBe(200)
    // Una passkey que no vale (o nada) y un código equivocado: dos intentos fallidos.
    expect((await operador.json('/reautenticar/passkey', {})).status).toBe(400)
    expect((await operador.formulario('/reautenticar/correo', {})).status).toBe(303)
    const bueno = f.codigoPara('usuario@ejemplo.com')
    expect((await operador.formulario('/reautenticar/codigo', { codigo: bueno === '000000' ? '111111' : '000000' })).status).toBe(400)
    // Y el bueno: modo seguro abierto, y anotado.
    expect((await operador.formulario('/reautenticar/codigo', { codigo: bueno })).status).toBe(303)
    const de = eventos(f, idOperador).filter((e) => e.evento.startsWith('modo_seguro'))
    expect(de.map((e) => [e.evento, JSON.parse(e.datos).via])).toEqual([
      ['modo_seguro_fallido', 'passkey'], ['modo_seguro_fallido', 'codigo'], ['modo_seguro', 'codigo'],
    ])
    expect(de.every((e) => e.actor_id === idOperador)).toBe(true)
    const delicado = filas(await (await operador.get('/panel/registro')).text())
    expect(delicado.filter((x) => /modo seguro/i.test(x[3] ?? '') && x[2] === 'usuario@ejemplo.com')).toHaveLength(3)
  })

  it('una cuenta cualquiera también deja rastro, pero no llena lo delicado ni el registro', async () => {
    const f = montar()
    const { operador, ana, idAna } = await conCreador(f)
    f.avanzar(11 * 60_000)
    for (let i = 0; i < 40; i++) expect((await ana.json('/reautenticar/passkey', {})).status).toBe(400)
    const fallidos = eventos(f, idAna).filter((e) => e.evento === 'modo_seguro_fallido')
    expect(fallidos.length).toBeGreaterThan(0)
    expect(fallidos.length).toBeLessThanOrEqual(10)
    const delicado = filas(await (await operador.get('/panel/registro')).text())
    expect(delicado.some((x) => x[2] === 'ana@ejemplo.com' && /modo seguro/i.test(x[3] ?? ''))).toBe(false)
  })
})

describe('lo delicado no se puede tapar con ruido', () => {
  it('500 entradas fallidas no empujan fuera un cambio de papel; las páginas y el filtro llegan a todo', async () => {
    const f = montar()
    const { operador, idAna } = await conCreador(f)
    expect((await operador.formulario(`/panel/personas/${idAna}`, { papel: 'equipo' })).status).toBe(303)
    const esElCambio = (x: string[]) => x[2] === 'ana@ejemplo.com' && /Equipo/.test(x[3] ?? '')
    // El ruido: lo que deja una inundación anónima de POST /entrar/passkey (o de cualquier otra puerta sin cuenta).
    for (let i = 0; i < 500; i++) { f.avanzar(1); anotar(f.ctx, 'entrada_fallida', { ip: '203.0.113.200', datos: { via: 'passkey' } }) }

    // Lo delicado (lo que abre el panel por defecto): el cambio está, el ruido no.
    const delicado = filas(await (await operador.get('/panel/registro')).text())
    expect(delicado.some(esElCambio)).toBe(true)
    expect(delicado.some((x) => x[4] === '203.0.113.200')).toBe(false)

    // Todo: la primera página es ruido, pero «Más antiguos» llega hasta el cambio.
    let html = await (await operador.get('/panel/registro?ver=todo')).text()
    expect(filas(html).some(esElCambio)).toBe(false)
    for (let pagina = 1; !filas(html).some(esElCambio); pagina++) {
      expect(pagina).toBeLessThan(20)
      const siguiente = html.match(/href="(\/panel\/registro\?[^"]*antes=\d+[^"]*)"/)
      expect(siguiente).not.toBeNull()
      html = await (await operador.get(siguiente![1].replace(/&amp;/g, '&'))).text()
    }

    // Y el filtro por evento lo trae a la primera, sin una sola fila de ruido.
    const solo = filas(await (await operador.get('/panel/registro?ver=todo&evento=papel_cambiado')).text())
    expect(solo.some(esElCambio)).toBe(true)
    expect(solo.every((x) => /papel/i.test(x[3] ?? ''))).toBe(true)
  })

  it('un evento o una página que no existen no rompen nada: se ignoran', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    for (const q of ['evento=no_existe', "evento=' or 1=1 --", 'antes=abc', 'antes=-5', 'ver=raro']) {
      expect((await operador.get(`/panel/registro?${q}`)).status, q).toBe(200)
    }
  })
})

describe('lo que hizo un creador no se va de lo delicado cuando deja de serlo', () => {
  it('quitado el creador (robado), sus entradas y su modo seguro siguen en lo delicado', async () => {
    const f = montar()
    crearCreador(f.ctx, 'usuario@viejo.com', 'Operador')
    const ladron = f.navegador('203.0.113.66')
    await ladron.entrarConCodigo(f, 'usuario@viejo.com')
    f.avanzar(11 * 60_000)
    expect((await ladron.formulario('/reautenticar/correo', {})).status).toBe(303)
    expect((await ladron.formulario('/reautenticar/codigo', { codigo: f.codigoPara('usuario@viejo.com') })).status).toBe(303)
    // El dueño de verdad nombra otro creador y quita al viejo, como hace `faro quitar-creador`.
    const nuevo = crearCreador(f.ctx, 'usuario@nuevo.com', 'Operador')
    const viejo = porCorreo(f.ctx, 'usuario@viejo.com')!
    cambiarPapel(f.ctx, viejo.id, 'usuario', ACTOR_LINEA, ACTOR_LINEA)
    cambiarEstado(f.ctx, viejo.id, 'suspendida', ACTOR_LINEA, ACTOR_LINEA)
    const operador = f.navegador('198.51.100.1')
    await operador.entrarConCodigo(f, nuevo.correo)
    const delicado = filas(await (await operador.get('/panel/registro')).text()).filter((x) => x[2] === 'usuario@viejo.com')
    expect(delicado.some((x) => /^Entró/.test(x[3]) && x[4] === '203.0.113.66')).toBe(true)
    expect(delicado.some((x) => /^Abrió el modo seguro/.test(x[3]) && x[4] === '203.0.113.66')).toBe(true)
    // Y lo de quien no era creador cuando pasó no se cuela: Ana entra y no sale en lo delicado.
    const ana = f.navegador('198.51.100.2')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    expect(filas(await (await operador.get('/panel/registro')).text()).some((x) => x[2] === 'ana@ejemplo.com')).toBe(false)
  })
})

describe('un Faro que ya tenía registro al actualizarse', () => {
  it('lo apuntado antes queda marcado con los creadores de entonces, y lo nuevo con el papel de cada momento', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('create table esquema (version integer not null); insert into esquema (version) values (3)')
    for (const m of MIGRACIONES.slice(0, 3)) db.exec(m)
    db.exec(`insert into usuarios (id, correo, papel, creada_en) values ('u_operador', 'usuario@ejemplo.com', 'creador', 0), ('u_ana', 'ana@ejemplo.com', 'usuario', 0);
      insert into registro (evento, usuario_id, datos, creado_en) values ('entro', 'u_operador', '{}', 1), ('entro', 'u_ana', '{}', 2), ('entrada_fallida', null, '{}', 3)`)
    migrar(db)
    expect(db.prepare('select usuario_id, de_creador from registro order by id').all()).toEqual([
      { usuario_id: 'u_operador', de_creador: 1 }, { usuario_id: 'u_ana', de_creador: 0 }, { usuario_id: null, de_creador: 0 },
    ])
    expect(db.prepare('select anulada_en from invitaciones').all()).toEqual([])
    db.close()
  })
})

describe('una invitación se puede anular desde el panel', () => {
  it('anulada (en modo seguro) deja de valer, se ve en la lista y queda en el registro', async () => {
    const f = montar()
    const { operador, idOperador } = await conCreador(f)
    expect((await operador.formulario('/panel/invitaciones', { correo: 'complice@ejemplo.com', papel: 'equipo' })).headers.get('location')).toBe('/panel/invitaciones?aviso=invitada')
    const token = f.cartero.buzon.at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]
    const id = (await (await operador.get('/panel/invitaciones')).text()).match(/\/panel\/invitaciones\/([\w-]+)\/anular/)![1]
    // Sin el modo seguro, no: a volver a demostrar quién eres.
    f.avanzar(11 * 60_000)
    expect((await operador.formulario(`/panel/invitaciones/${id}/anular`, {})).headers.get('location')).toMatch(/^\/reautenticar/)
    expect((await f.navegador('203.0.113.5').get(`/invitacion/${token}`)).status).toBe(200)
    expect((await operador.formulario('/reautenticar/correo', {})).status).toBe(303)
    expect((await operador.formulario('/reautenticar/codigo', { codigo: f.codigoPara('usuario@ejemplo.com') })).status).toBe(303)
    expect((await operador.formulario(`/panel/invitaciones/${id}/anular`, {})).headers.get('location')).toBe('/panel/invitaciones?aviso=anulada')
    const complice = f.navegador('203.0.113.5')
    expect((await complice.get(`/invitacion/${token}`)).status).toBe(410)
    expect((await complice.formulario(`/invitacion/${token}`, {})).status).toBe(410)
    expect(porCorreo(f.ctx, 'complice@ejemplo.com')).toBeUndefined()
    const lista = await (await operador.get('/panel/invitaciones')).text()
    expect(lista).toContain('anulada')
    expect(lista).not.toContain(`/panel/invitaciones/${id}/anular`)
    const fila = filas(await (await operador.get('/panel/registro')).text()).find((x) => /anul/i.test(x[3] ?? ''))
    expect(fila?.[1]).toBe('usuario@ejemplo.com')
    expect(fila?.[3]).toContain('complice@ejemplo.com')
    void idOperador
  })

  it('una invitación ya usada no se anula (ni cambia nada)', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    await operador.formulario('/panel/invitaciones', { correo: 'bea@ejemplo.com', papel: 'probador' })
    const token = f.cartero.buzon.at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]
    const id = (await (await operador.get('/panel/invitaciones')).text()).match(/\/panel\/invitaciones\/([\w-]+)\/anular/)![1]
    expect((await f.navegador('203.0.113.5').formulario(`/invitacion/${token}`, {})).status).toBe(303)
    expect((await operador.formulario(`/panel/invitaciones/${id}/anular`, {})).headers.get('location')).toBe('/panel/invitaciones?aviso=anulada-mal')
    expect(porCorreo(f.ctx, 'bea@ejemplo.com')!.papel).toBe('probador')
  })
})

describe('nadie se hace pasar por la línea de órdenes', () => {
  it('una petición que dice venir de «linea-de-ordenes» en X-Forwarded-For no sale como la línea de órdenes', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    const falso = f.navegador(ACTOR_LINEA)
    expect((await falso.formulario('/entrar/correo', { correo: 'nadie@ejemplo.com' })).status).toBe(303)
    const bueno = f.codigoPara('nadie@ejemplo.com')
    expect((await falso.formulario('/entrar/codigo', { codigo: bueno === '000000' ? '111111' : '000000' })).status).toBe(400)
    const fila = filas(await (await operador.get('/panel/registro?ver=todo&evento=entrada_fallida')).text())[0]
    expect(fila).toBeDefined()
    expect(fila[1]).not.toBe('línea de órdenes')
    expect(fila[4]).not.toBe('servidor')
  })
})

describe('la puerta de las passkeys no se puede usar para llenar el registro', () => {
  it('sin una ceremonia de verdad no se anota nada, y a la 31.ª petición se frena', async () => {
    const f = montar()
    const antes = todos(f.ctx.db, 'select id from registro').length
    const atacante = f.navegador('203.0.113.66')
    const codigos: number[] = []
    for (let i = 0; i < 60; i++) codigos.push((await atacante.json('/entrar/passkey', {})).status)
    expect(codigos.slice(0, 30).every((s) => s === 400)).toBe(true)
    expect(codigos.slice(30).every((s) => s === 429)).toBe(true)
    expect(todos(f.ctx.db, 'select id from registro').length).toBe(antes)
  })

  it('con una ceremonia de verdad, el fallo sí se anota (una vez por ceremonia)', async () => {
    const f = montar()
    const n = f.navegador('203.0.113.67')
    const o = await (await n.json('/entrar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const p = new Passkey()
    expect((await n.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones) })).status).toBe(400)
    expect((await n.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones) })).status).toBe(400)
    expect(todos<{ evento: string; ip: string }>(f.ctx.db, `select evento, ip from registro where evento = 'entrada_fallida'`)).toEqual([{ evento: 'entrada_fallida', ip: '203.0.113.67' }])
  })
})

describe('cada evento se cuenta con palabras', () => {
  it('el resumen de entradas fallidas dice cuántas fueron y entre qué horas', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    const { anotarEntradaFallida, TOPE_FALLIDAS_POR_HORA } = await import('../../src/cuentas/registro.ts')
    for (let i = 0; i < TOPE_FALLIDAS_POR_HORA + 37; i++) anotarEntradaFallida(f.ctx, { ip: '203.0.113.9' })
    const fila = filas(await (await operador.get('/panel/registro?ver=todo&evento=entradas_fallidas_resumidas')).text())
    expect(fila).toHaveLength(1)
    expect(fila[0][3]).toMatch(/37 entradas fallidas más/)
    expect(fila[0][3]).toMatch(/\d{2}:\d{2}/)
  })

  it('ningún evento sale con su nombre interno en la actividad de una cuenta', async () => {
    const { EVENTOS } = await import('../../src/cuentas/registro.ts')
    const { textoEvento } = await import('../../src/web/vistas/cuenta.ts')
    const datos = JSON.stringify({ nombre: 'n', id: 'i', via: 'passkey', metodo: 'correo', proveedor: 'github', edicion: 'esme', sistema: 'linux', cerradas: 2,
      papel: 'equipo', plan: 'pro', estado: 'activa', correo: 'a@b.c', version: '1.0.0', canal: 'estable', producto: 'esme', porcentaje: 50, cuenta: 3, desde: 0, hasta: 3_600_000 })
    for (const evento of EVENTOS) {
      const t = textoEvento({ id: 1, evento, usuario_id: 'u', actor_id: 'u', datos, ip: null, creado_en: 0, de_creador: 0 })
      expect(t, evento).not.toBe(evento.replace(/_/g, ' '))
      expect(t, evento).not.toMatch(/_|undefined/)
    }
  })
})

describe('volver de confirmar quién eres', () => {
  it('no trae el aviso de la acción anterior: la segunda llave no se revocó y no se dice que sí', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    const a = crearLlave(f.ctx, 'A', null, null), b = crearLlave(f.ctx, 'B', null, null)
    f.avanzar(9 * 60_000) // aún en modo seguro: la primera se revoca
    expect((await operador.formulario(`/panel/llaves/${a.id}/revocar`, {})).headers.get('location')).toBe('/panel/llaves?aviso=revocada')
    f.avanzar(2 * 60_000) // el modo seguro se acabó: la segunda se corta antes de hacerse
    // El navegador manda de Referer la página a la que llegó tras la primera (la política es same-origin).
    const r = await operador.pedir(`/panel/llaves/${b.id}/revocar`, {
      method: 'POST', body: new URLSearchParams({}),
      headers: { 'content-type': 'application/x-www-form-urlencoded', referer: `${URL_FARO}/panel/llaves?aviso=revocada` },
    })
    const siguiente = new URL(r.headers.get('location')!, URL_FARO).searchParams.get('siguiente')!
    expect(siguiente).toBe('/panel/llaves')
    expect((await operador.formulario('/reautenticar/correo', { siguiente })).status).toBe(303)
    const vuelta = await operador.formulario('/reautenticar/codigo', { codigo: f.codigoPara('usuario@ejemplo.com') })
    expect(vuelta.headers.get('location')).toBe('/panel/llaves')
    expect(await (await operador.get(vuelta.headers.get('location')!)).text()).not.toContain('Llave revocada.')
    expect(todos<{ revocada_en: number | null }>(f.ctx.db, 'select revocada_en from llaves_api where id = ?', b.id)[0].revocada_en).toBeNull()
  })

  it('el resto de la consulta sí se queda, y una página que solo traía el aviso vuelve sin «?»', async () => {
    const f = montar()
    const { operador } = await conCreador(f)
    f.avanzar(11 * 60_000)
    const siguienteDe = async (referer: string) => {
      const r = await operador.pedir('/panel/llaves', {
        method: 'POST', body: new URLSearchParams({ nombre: 'C' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded', referer: `${URL_FARO}${referer}` },
      })
      return new URL(r.headers.get('location')!, URL_FARO).searchParams.get('siguiente')
    }
    expect(await siguienteDe('/cuenta/correo?paso=codigo')).toBe('/cuenta/correo?paso=codigo')
    expect(await siguienteDe('/panel/registro?aviso=x&ver=todo')).toBe('/panel/registro?ver=todo')
    expect(await siguienteDe('/cuenta?aviso=passkey-borrada')).toBe('/cuenta')
  })
})
