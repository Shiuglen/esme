// El registro del panel: quién lo hizo y a quién le pasó (dos columnas, no una), el modo seguro que deja rastro, lo
// delicado que el ruido no puede tapar, y las páginas y el filtro por evento para llegar a todo lo demás.
import { describe, expect, it } from 'vitest'
import { crearLlave } from '../../src/cuentas/llaves-api.ts'
import { anotar } from '../../src/cuentas/registro.ts'
import { crearCreador, porCorreo } from '../../src/cuentas/usuarios.ts'
import { ejecutar, todos } from '../../src/db/base.ts'
import { montar, type Faro } from '../ayuda.ts'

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
