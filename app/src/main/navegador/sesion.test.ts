import { describe, expect, it, vi } from 'vitest'
import { NavegacionFalsa, type Web } from './falsa-prueba'
import { SesionNavegador, type DepsSesion } from './sesion'
import { verificarCadena } from './rastro'
import type { Consecuencia } from './tipos'

const T = 'https://tienda.ejemplo'
const web = (): Web => ({
  [`${T}/`]: () => ({ titulo: 'Tienda', textos: ['Bienvenida'], els: [
    { pid: 1, rol: 'textbox', nombre: 'Correo', clave: 'correo', tipo: 'email', form: 10, valor: '' },
    { pid: 2, rol: 'textbox', nombre: 'Contraseña', tipo: 'password', form: 10, valor: '' },
    { pid: 3, rol: 'checkbox', nombre: 'Recordarme', estados: ['sin marcar'], form: 10 },
    { pid: 4, rol: 'button', nombre: 'Entrar', tipo: 'submit', form: 10, alClic: (p) => p.ir(`${T}/dentro`) },
    { pid: 5, rol: 'combobox', nombre: 'País', opciones: ['España', 'Portugal'], valor: 'España' },
    { pid: 6, rol: 'link', nombre: 'Ofertas', alClic: (p) => p.alAbrir(`${T}/ofertas`) },
    { pid: 7, rol: 'button', nombre: 'Comprar ahora', alClic: (p) => p.ir(`${T}/comprado`) },
    { pid: 8, rol: 'link', nombre: 'Factura', alClic: (p) => p.descargar('factura.pdf', 1234) },
    { pid: 9, rol: 'button', nombre: 'Tapado', tapado: true },
    { pid: 11, rol: 'textbox', nombre: 'Teléfono', valor: '', mascara: (v) => v.replace(/\D/g, '') },
    { pid: 12, rol: 'button', nombre: 'Sordo', sordo: true, alClic: (p) => { p.pagina.textos!.push('pulsado desde la página') } },
    { pid: 13, rol: 'button', nombre: 'Siguiente', alClic: (p) => p.ir(`${T}/dentro`) },
  ] }),
  [`${T}/dentro`]: () => ({ titulo: 'Dentro', textos: ['Hola, Ana'], els: [{ pid: 1, rol: 'link', nombre: 'Salir' }] }),
  [`${T}/ofertas`]: () => ({ titulo: 'Ofertas', textos: ['Todo a mitad de precio'], els: [] }),
  [`${T}/comprado`]: () => ({ titulo: 'Gracias', textos: ['Pedido hecho'], els: [] }),
})
const SECRETO = 'clave-de-mentira-' + 'x'.repeat(12)
function sesion(o: Partial<DepsSesion> = {}) {
  const nav = new NavegacionFalsa(web())
  const s = new SesionNavegador('tarea-1', true, { navegacion: nav, carpeta: '/copia', secretos: () => [SECRETO], ...o })
  return { s, nav, pestana: () => nav.pestanas.at(-1)! }
}
const si = vi.fn(async () => true)
const no = vi.fn(async () => false)

describe('la sesión del navegador', () => {
  it('abre, hace la foto con referencias y apunta el paso en el rastro', async () => {
    const { s } = sesion()
    const f = await s.abrir(`${T}/`)
    expect(f.texto).toContain('e1 campo «Correo» (email)')
    expect(f.texto).toContain('e4 botón «Entrar» (envía el formulario)')
    expect(s.rastro.pasos[0]).toMatchObject({ op: 'abrir', ok: true, comprobada: true, url: `${T}/` })
    expect(s.rastro.pasos[0].despues).toMatch(/^[0-9a-f]{64}$/)
    await expect(s.abrir('file:///etc/passwd')).rejects.toThrow('solo http y https')
  })

  it('varias acciones en una llamada, cada una comprobada leyendo la página', async () => {
    const { s, pestana } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([
      { op: 'escribir', ref: 'e1', texto: 'ana@ejemplo.org' },
      { op: 'marcar', ref: 'e3' },
      { op: 'elegir', ref: 'e5', opcion: 'portugal' },
    ], si)
    expect(r.parada).toBeUndefined()
    expect(r.hechas.map((h) => [h.ok, h.comprobada])).toEqual([[true, true], [true, true], [true, true]])
    expect(pestana().el(1)!.valor).toBe('ana@ejemplo.org')
    expect(r.foto.texto).toContain('e3 casilla «Recordarme» (marcado)')
    expect(r.foto.texto).toContain('e5 lista «País» = "Portugal"')
    expect(si).not.toHaveBeenCalled()
    expect(s.rastro.pasos.map((p) => p.linea)).toEqual(['abrir https://tienda.ejemplo/ (pestaña p1)', 'escribir «ana@ejemplo.org» en e1 «Correo»', 'marcar e3 «Recordarme»', 'elegir «portugal» en e5 «País»'])
  })

  it('lo que la página cambia al escribir se dice: hecho, pero sin comprobar', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'escribir', ref: 'e10', texto: '600 11 22 33' }], si)
    expect(r.hechas[0]).toMatchObject({ ok: true, comprobada: false, nota: 'la página dejó «600112233»' })
  })

  it('enviar un formulario con contraseña te necesita: sin tu sí, no se envía', async () => {
    const { s, pestana } = sesion()
    await s.abrir(`${T}/`)
    const pide = vi.fn(async (_c: Consecuencia) => false)
    const r = await s.actuar([{ op: 'clic', ref: 'e4' }], pide)
    expect(pide).toHaveBeenCalledWith(expect.objectContaining({ clase: 'formulario-sensible' }))
    expect(r.teNecesita?.clase).toBe('formulario-sensible')
    expect(r.parada).toContain('te necesita')
    expect(pestana().url()).toBe(`${T}/`)
    const r2 = await s.actuar([{ op: 'clic', ref: 'e4' }], si)
    expect(r2.hechas[0]).toMatchObject({ ok: true, comprobada: true })
    expect(pestana().url()).toBe(`${T}/dentro`)
  })

  it('escribir una contraseña te necesita y no queda en el rastro', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const pide = vi.fn(async () => true)
    const r = await s.actuar([{ op: 'escribir', ref: 'e2', texto: 'mi-clave-secreta' }], pide)
    expect(pide).toHaveBeenCalledWith(expect.objectContaining({ clase: 'campo-sensible' }))
    expect(r.hechas[0]).toMatchObject({ ok: true, comprobada: true })
    expect(JSON.stringify(s.rastro.pasos)).not.toContain('mi-clave-secreta')
    expect(r.foto.texto).not.toContain('mi-clave-secreta')
  })

  it('una clave del llavero no se teclea nunca, ni con permiso', async () => {
    const { s, pestana } = sesion()
    await s.abrir(`${T}/`)
    const pide = vi.fn(async () => true)
    const r = await s.actuar([{ op: 'escribir', ref: 'e1', texto: `hola ${SECRETO}` }], pide)
    expect(pide).not.toHaveBeenCalled()
    expect(r.hechas[0]).toMatchObject({ ok: false })
    expect(r.parada).toContain('nunca')
    expect(pestana().el(1)!.valor).toBe('')
  })

  it('comprar te necesita', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'clic', ref: 'e7' }], no)
    expect(r.teNecesita).toMatchObject({ clase: 'boton', motivo: 'Pulsar «Comprar ahora»' })
  })

  it('si algo tapa el elemento no se pulsa a ciegas', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'clic', ref: 'e9' }, { op: 'clic', ref: 'e12' }], si)
    expect(r.hechas).toHaveLength(1)
    expect(r.parada).toContain('tapado')
  })

  it('si el clic de verdad no llega, se hace desde la página y se dice que no está comprobado', async () => {
    const { s, pestana } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'clic', ref: 'e11' }], si)
    expect(r.hechas[0]).toMatchObject({ ok: true, comprobada: false, nota: expect.stringContaining('desde la página') })
    expect(pestana().pagina.textos).toContain('pulsado desde la página')
  })

  it('la tanda se para si la página cambió de dirección y lo que sigue usa una referencia vieja', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'clic', ref: 'e12' }, { op: 'escribir', ref: 'e1', texto: 'x' }], si)
    expect(r.hechas).toHaveLength(1)
    expect(r.parada).toContain('cambió de dirección')
    expect(r.foto.texto).toContain('Hola, Ana')
  })

  it('si el elemento de la foto ya no es el mismo, no se toca', async () => {
    const { s, pestana } = sesion()
    await s.abrir(`${T}/`)
    pestana().el(13)!.nombre = 'Borrar todo'
    const r = await s.actuar([{ op: 'clic', ref: 'e12' }], si)
    expect(r.hechas[0]).toMatchObject({ ok: false, nota: expect.stringContaining('ahora se llama «Borrar todo»') })
  })

  it('una referencia que no está en la última foto para la tanda', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'clic', ref: 'e99' }], si)
    expect(r.parada).toBe('e99 no está en la última foto: pide otra')
  })

  it('lo que la página abre en otra ventana se abre como pestaña nuestra', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'clic', ref: 'e6' }], si)
    expect(r.hechas[0].nota).toContain('una pestaña nueva: p2')
    expect(r.foto.titulo).toBe('Ofertas')
    expect(s.vista().pestanas.map((p) => [p.id, p.activa])).toEqual([['p1', false], ['p2', true]])
    const r2 = await s.actuar([{ op: 'pestana', pestana: 'p1' }], si)
    expect(r2.foto.titulo).toBe('Tienda')
    await s.actuar([{ op: 'pestana', cerrar: 'p2' }], si)
    expect(s.vista().pestanas).toHaveLength(1)
  })

  it('descargar te necesita y va a la carpeta de la tarea; sin armar, la descarga se cancela', async () => {
    const { s, nav } = sesion()
    await s.abrir(`${T}/`)
    await s.actuar([{ op: 'clic', ref: 'e8' }], si)
    expect(nav.canceladas).toBe(1)
    const pide = vi.fn(async () => true)
    const r = await s.actuar([{ op: 'descargar', ref: 'e8' }], pide)
    expect(pide).toHaveBeenCalledWith(expect.objectContaining({ clase: 'descarga' }))
    expect(r.hechas[0]).toMatchObject({ ok: true, comprobada: true, nota: 'guardado en /copia/factura.pdf (1234 bytes)' })
  })

  it('sin carpeta de la tarea no hay descarga', async () => {
    const { s } = sesion({ carpeta: undefined })
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'descargar', ref: 'e8' }], si)
    expect(r.hechas[0]).toMatchObject({ ok: false, nota: 'esta sesión no tiene carpeta para descargas' })
  })

  it('esperar a un texto, con plazo', async () => {
    let ahora = 0
    const { s, pestana } = sesion({ reloj: () => ahora, dormir: async (ms) => { ahora += ms; if (ahora >= 500) pestana().pagina.textos!.push('Aviso listo') } })
    await s.abrir(`${T}/`)
    const r = await s.actuar([{ op: 'esperar', texto: 'aviso listo', ms: 2000 }], si)
    expect(r.hechas[0]).toMatchObject({ ok: true, comprobada: true })
    const r2 = await s.actuar([{ op: 'esperar', texto: 'nunca', ms: 1000 }], si)
    expect(r2.hechas[0]).toMatchObject({ ok: false, nota: 'pasaron 1000 ms y no apareció' })
  })

  it('atrás y adelante', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    await s.abrir(`${T}/dentro`)
    const r = await s.actuar([{ op: 'atras' }], si)
    expect(r.hechas[0]).toMatchObject({ ok: true, comprobada: true })
    expect(r.foto.titulo).toBe('Tienda')
    expect((await s.actuar([{ op: 'adelante' }], si)).foto.titulo).toBe('Dentro')
    expect((await s.actuar([{ op: 'adelante' }], si)).hechas[0].ok).toBe(false)
  })

  it('el recibo: acciones, comprobadas, objetivos, llamadas y la cadena entera', async () => {
    const { s } = sesion()
    await s.abrir(`${T}/`)
    await s.actuar([{ op: 'escribir', ref: 'e1', texto: 'ana@ejemplo.org' }, { op: 'clic', ref: 'e12' }], si)
    expect(s.recibo().estado).toBe('sin-pruebas')
    const ok = await s.comprobar({ contiene: 'Hola, Ana', url: '/dentro' })
    expect(ok).toMatchObject({ pasa: true })
    const rec = s.recibo()
    expect(rec).toMatchObject({ estado: 'verificado', acciones: 3, comprobadas: 3, objetivos: { pasaron: 1, total: 1 }, cadena: { ok: true } })
    expect(rec.llamadas.navegador).toBeGreaterThan(0)
    expect(verificarCadena(s.rastro.pasos).ok).toBe(true)
    expect((await s.comprobar({ elemento: { rol: 'enlace', nombre: 'Salir' } })).pasa).toBe(true)
    expect((await s.comprobar({ contiene: 'Error' })).pasa).toBe(false)
    expect(s.recibo().estado).toBe('falla')
  })

  it('cerrar cierra las pestañas y la partición', async () => {
    const { s, nav } = sesion()
    await s.abrir(`${T}/`)
    await s.cerrar()
    expect(nav.cerrada).toBe(true)
    expect(nav.pestanas[0].cerrada()).toBe(true)
    await expect(s.foto()).rejects.toThrow('No hay ninguna página abierta')
  })
})
