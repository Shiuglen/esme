import { describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crearAlmacen, type Guardado } from './almacen'
import { crearFallos, lotesDe, MAX_BYTES, MAX_POR_ENVIO } from './servicio'
import type { Entrada } from './nucleo'

const ctx = { casa: '/home/lucia', raices: ['/opt/Esme/resources/app.asar'] }
const INSTALACION = 'a'.repeat(32)
type Peticion = { url: string; cabeceras: Record<string, string>; cuerpo: any }

/** Un Faro de mentira: guarda lo que recibe y responde lo que se le diga. */
function faroDeMentira(respuesta: (p: Peticion) => Response = () => new Response(JSON.stringify({ ok: true }), { status: 200 })) {
  const recibido: Peticion[] = []
  const http = (async (url: string, init: RequestInit) => {
    const p = { url, cabeceras: init.headers as Record<string, string>, cuerpo: JSON.parse(String(init.body)) }
    recibido.push(p)
    return respuesta(p)
  }) as unknown as typeof fetch
  return { http, recibido }
}

function conReloj() {
  const timers: { f: () => void; ms: number }[] = []
  return {
    reloj: { setTimeout: ((f: () => void, ms: number) => { const t = { f, ms, unref() {} }; timers.push(t); return t }) as unknown as typeof setTimeout,
      clearTimeout: ((t: unknown) => { const i = timers.indexOf(t as never); if (i !== -1) timers.splice(i, 1) }) as typeof clearTimeout },
    timers,
    disparar() { const t = timers.shift(); t?.f() },
  }
}

function montar(o: { http?: typeof fetch; faro?: string | null; token?: string | null; modo?: 'preguntar' | 'siempre' | 'nunca'; tras?: boolean } = {}) {
  const almacen = crearAlmacen(() => join(mkdtempSync(join(tmpdir(), 'fallos-')), 'fallos.json'))
  if (o.modo) almacen.ponerModo(o.modo)
  const r = conReloj()
  const f = faroDeMentira()
  const vistas: unknown[] = []
  const fallos = crearFallos({
    almacen, contexto: () => ctx, version: () => '0.2.0', producto: () => 'esme', sistema: () => 'linux-x64',
    trasActualizar: () => o.tras ?? false,
    faro: () => (o.faro === undefined ? 'https://faro.prueba' : o.faro), http: o.http ?? f.http,
    token: async () => o.token ?? null, instalacion: () => INSTALACION, reloj: r.reloj, alCambiar: (v) => vistas.push(v),
  })
  return { fallos, almacen, recibido: f.recibido, reloj: r, vistas }
}

const error = (mensaje = 'x is not a function', funcion = 'foo'): Entrada => ({
  proceso: 'principal', tipo: 'excepcion', nombre: 'TypeError', mensaje,
  pila: `TypeError: ${mensaje}\n    at ${funcion} (/opt/Esme/resources/app.asar/out/main/index.js:10:2)`,
})

describe('el informe de fallos', () => {
  it('envía exactamente el JSON que enseña la vista, con la instalación y sin cuenta si no hay', async () => {
    const m = montar()
    m.fallos.anotar(error())
    m.fallos.anotar(error())
    const cuerpo = JSON.parse(m.fallos.vista().cuerpo)
    const r = await m.fallos.enviar()
    expect(r).toEqual({ ok: true, enviados: 1 })
    expect(m.recibido).toHaveLength(1)
    expect(m.recibido[0].url).toBe('https://faro.prueba/v1/fallos')
    expect(m.recibido[0].cuerpo).toEqual(cuerpo)
    expect(m.recibido[0].cabeceras['X-Esme-Instalacion']).toBe(INSTALACION)
    expect(m.recibido[0].cabeceras.Authorization).toBeUndefined()
    expect(cuerpo).toMatchObject({ formato: 'esme-fallos/1', producto: 'esme', version: '0.2.0', sistema: 'linux-x64' })
    expect(cuerpo.fallos[0]).toMatchObject({ proceso: 'principal', tipo: 'excepcion', veces: 2, tras_actualizar: false })
    expect(Object.keys(cuerpo.fallos[0]).sort()).toEqual(['huella', 'mensaje', 'pila', 'primera', 'proceso', 'tipo', 'tras_actualizar', 'ultima', 'veces'])
    expect(Object.keys(cuerpo).sort()).toEqual(['fallos', 'formato', 'producto', 'sistema', 'version'])
  })

  it('con tu cuenta, va también tu token', async () => {
    const m = montar({ token: 'tok' })
    m.fallos.anotar(error())
    await m.fallos.enviar()
    expect(m.recibido[0].cabeceras.Authorization).toBe('Bearer tok')
  })

  it('lo enviado no se repite; si vuelve a pasar, sale solo la diferencia', async () => {
    const m = montar()
    m.fallos.anotar(error()); m.fallos.anotar(error())
    await m.fallos.enviar()
    expect((await m.fallos.enviar()).ok).toBe(true)
    expect(m.recibido).toHaveLength(1)
    m.fallos.anotar(error())
    await m.fallos.enviar()
    expect(m.recibido).toHaveLength(2)
    expect(m.recibido[1].cuerpo.fallos[0].veces).toBe(1)
    expect(m.fallos.vista().fallos[0].enviado).toBe(true)
  })

  it('sin Faro o sin red se queda aquí, con el motivo', async () => {
    const sin = montar({ faro: null })
    sin.fallos.anotar(error())
    expect(await sin.fallos.enviar()).toMatchObject({ ok: false })
    expect(sin.fallos.vista().pendientes).toBe(1)
    const caido = montar({ http: (async () => { throw new Error('ECONNREFUSED') }) as unknown as typeof fetch })
    caido.fallos.anotar(error())
    const r = await caido.fallos.enviar()
    expect(r.ok).toBe(false)
    expect(caido.fallos.vista().pendientes).toBe(1)
    expect(caido.fallos.vista().ultimoEnvio).toMatchObject({ ok: false })
  })

  it('un 400 del Faro no marca nada como enviado y dice su mensaje', async () => {
    const f = faroDeMentira(() => new Response(JSON.stringify({ mensaje: 'Campo desconocido: x' }), { status: 400 }))
    const m = montar({ http: f.http })
    m.fallos.anotar(error())
    expect(await m.fallos.enviar()).toMatchObject({ ok: false, motivo: 'Campo desconocido: x' })
    expect(m.fallos.vista().pendientes).toBe(1)
  })

  describe('los modos', () => {
    it('«preguntar» (el de serie): lo nuevo pide aviso una vez por sesión y no envía nada solo', () => {
      const m = montar()
      expect(m.fallos.vista().modo).toBe('preguntar')
      m.fallos.anotar(error())
      expect(m.fallos.vista().avisar).toBe(true)
      m.fallos.avisoVisto()
      expect(m.fallos.vista().avisar).toBe(false)
      m.fallos.anotar(error('otro', 'bar'))
      expect(m.fallos.vista().avisar).toBe(false)
      expect(m.reloj.timers).toHaveLength(0)
      expect(m.recibido).toHaveLength(0)
    })

    it('«siempre»: se junta unos segundos y sale solo; si falla, reintenta con espera creciente', async () => {
      let caido = true
      const f = faroDeMentira(() => (caido ? new Response('{}', { status: 503 }) : new Response('{"ok":true}', { status: 200 })))
      const m = montar({ modo: 'siempre', http: f.http })
      m.fallos.anotar(error()); m.fallos.anotar(error('otro', 'bar'))
      expect(m.reloj.timers).toHaveLength(1)
      expect(m.fallos.vista().avisar).toBe(false)
      m.reloj.disparar(); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0))
      expect(f.recibido).toHaveLength(1)
      const primera = m.reloj.timers[0].ms
      m.reloj.disparar(); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0))
      expect(m.reloj.timers[0].ms).toBe(primera * 2)
      caido = false
      m.reloj.disparar(); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0))
      expect(m.fallos.vista().pendientes).toBe(0)
      expect(m.reloj.timers).toHaveLength(0)
    })

    it('«nunca»: ni avisa ni envía solo (enviar a mano sigue siendo tu decisión)', async () => {
      const m = montar({ modo: 'nunca' })
      m.fallos.anotar(error())
      expect(m.fallos.vista().avisar).toBe(false)
      expect(m.reloj.timers).toHaveLength(0)
      await m.fallos.enviar()
      expect(m.recibido).toHaveLength(1)
    })

    it('un modo que no existe no se guarda', () => {
      const m = montar()
      expect(m.fallos.ponerModo('a veces')).toMatchObject({ ok: false })
      expect(m.fallos.vista().modo).toBe('preguntar')
    })
  })

  it('tras_actualizar viaja con el fallo', () => {
    const m = montar({ tras: true })
    m.fallos.anotar(error())
    expect(JSON.parse(m.fallos.vista().cuerpo).fallos[0].tras_actualizar).toBe(true)
  })

  it('anotar nunca lanza, aunque lo que llegue sea basura', () => {
    const m = montar()
    expect(() => m.fallos.anotar({ proceso: 'ventana', tipo: 'excepcion', nombre: undefined as never, mensaje: null as never, pila: 42 as never })).not.toThrow()
  })

  it('ningún secreto ni tu carpeta llegan al Faro', async () => {
    const m = montar()
    const clave = ['sk', 'ant', 'api03', 'AbCdEf0123456789xyz'].join('-')   // a trozos: no es un secreto de verdad
    m.fallos.anotar({ ...error(`falló con ${clave} en /home/lucia/clientes/acme/plan.md`), pila: 'Error\n    at /home/lucia/clientes/acme/x.js:1:1' })
    await m.fallos.enviar()
    const texto = JSON.stringify(m.recibido[0].cuerpo)
    expect(texto).not.toMatch(/AbCdEf0123456789xyz|lucia/)
  })
})

describe('lotesDe: lo que el Faro acepta', () => {
  const g = (i: number, version = '0.2.0', pila = ''): Guardado => ({ huella: i.toString(16).padStart(16, '0'), proceso: 'principal', tipo: 'excepcion', mensaje: `m${i}`, pila, version, veces: 3, enviadas: 1, primera: 'a', ultima: 'b', tras_actualizar: false })

  it('uno por versión y como mucho 20 fallos por lote; veces es lo que falta por enviar', () => {
    const ls = lotesDe([...Array.from({ length: 25 }, (_, i) => g(i)), g(99, '0.1.1')], { producto: 'esme', sistema: 'win-x64' })
    expect(ls.map((l) => [l.cuerpo.version, l.cuerpo.fallos.length])).toEqual([['0.2.0', MAX_POR_ENVIO], ['0.2.0', 5], ['0.1.1', 1]])
    expect(ls[0].cuerpo.fallos[0].veces).toBe(2)
    expect(ls[0].incluidos[0].veces).toBe(3)
  })

  it('ningún lote pasa de los 60 KB', () => {
    const ls = lotesDe(Array.from({ length: 20 }, (_, i) => g(i, '0.2.0', 'ñ'.repeat(4000))), { producto: 'esme', sistema: 'linux-x64' })
    expect(ls.length).toBeGreaterThan(1)
    for (const l of ls) expect(Buffer.byteLength(JSON.stringify(l.cuerpo))).toBeLessThanOrEqual(MAX_BYTES)
  })
})
