// La vuelta de la entrada con un clic: un servidor en 127.0.0.1 que espera UNA respuesta del navegador con su estado.
// Se prueba con peticiones de verdad (node:http), porque lo que importa es lo que acepta y lo que no.
import { request } from 'node:http'
import { networkInterfaces } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { abrirVuelta, type Vuelta } from './vuelta'

const ESTADO = 'estado-de-prueba-0123456789abcdef'
const abiertas: Vuelta[] = []
afterEach(() => { for (const v of abiertas.splice(0)) v.cerrar() })

async function abrir(o?: { tope?: number }) {
  const v = await abrirVuelta(ESTADO, o)
  abiertas.push(v)
  return v
}

/** Un GET de verdad; con `host` se puede mentir en la cabecera Host (como haría una página con DNS rebinding). */
function pedir(url: string, host?: string): Promise<{ status: number; location: string | null; cuerpo: string }> {
  return new Promise((ok, mal) => {
    const u = new URL(url)
    const r = request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers: host ? { host } : {} }, (res) => {
      let cuerpo = ''
      res.setEncoding('utf8')
      res.on('data', (t) => { cuerpo += t })
      res.on('end', () => ok({ status: res.statusCode ?? 0, location: res.headers.location ?? null, cuerpo }))
    })
    r.on('error', mal)
    r.end()
  })
}

/** Un GET con la ruta tal cual va en la línea de la petición (sin pasar por URL, que la arreglaría). */
function pedirRuta(v: Vuelta, ruta: string): Promise<number> {
  return new Promise((ok, mal) => {
    const port = new URL(v.url).port
    const r = request({ host: '127.0.0.1', port, path: ruta, method: 'GET', timeout: 3_000 }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode ?? 0)) })
    r.on('timeout', () => r.destroy(new Error(`sin respuesta para ${ruta}`)))
    r.on('error', mal)
    r.end()
  })
}

describe('la vuelta en 127.0.0.1', () => {
  it('escucha en 127.0.0.1, en un puerto alto, con la ruta fija', async () => {
    const v = await abrir()
    expect(v.url).toMatch(/^http:\/\/127\.0\.0\.1:\d{4,5}\/esme\/vuelta$/)
    expect(Number(new URL(v.url).port)).toBeGreaterThanOrEqual(1024)
  })

  it('recoge el código con su estado y deja al navegador esperando hasta que Esme dice adónde mandarlo', async () => {
    const v = await abrir()
    const respuesta = pedir(`${v.url}?code=el-codigo&state=${ESTADO}&iss=${encodeURIComponent('https://faro.esme.app')}`)
    expect(await v.resultado).toEqual({ code: 'el-codigo', iss: 'https://faro.esme.app' })
    v.responder('https://faro.esme.app/conectado')
    const r = await respuesta
    expect(r.status).toBe(303)
    expect(r.location).toBe('https://faro.esme.app/conectado')
  })

  it('el «Ahora no» del navegador llega como error', async () => {
    const v = await abrir()
    const respuesta = pedir(`${v.url}?error=access_denied&state=${ESTADO}&iss=x`)
    expect(await v.resultado).toEqual({ error: 'access_denied' })
    v.responder('https://faro.esme.app/conectado?no=1')
    expect((await respuesta).status).toBe(303)
  })

  it('una respuesta con otro estado no cuenta (y la de verdad, después, sí)', async () => {
    const v = await abrir()
    const mala = await pedir(`${v.url}?code=robado&state=otro-estado-cualquiera-000000`)
    expect(mala.status).toBe(400)
    const buena = pedir(`${v.url}?code=bueno&state=${ESTADO}&iss=x`)
    expect(await v.resultado).toEqual({ code: 'bueno', iss: 'x' })
    v.responder('https://faro.esme.app/conectado')
    await buena
  })

  it('otra ruta, otro método u otro Host (DNS rebinding) no cuentan', async () => {
    const v = await abrir()
    const base = new URL(v.url)
    expect((await pedir(`${base.origin}/otra?code=c&state=${ESTADO}`)).status).toBe(404)
    expect((await pedir(`${v.url}?code=c&state=${ESTADO}`, `malo.example:${base.port}`)).status).toBe(400)
    expect((await pedir(`${v.url}?code=c&state=${ESTADO}`, `localhost:${base.port}`)).status).toBe(400)
    const buena = pedir(`${v.url}?code=c&state=${ESTADO}&iss=x`)
    expect(await v.resultado).toEqual({ code: 'c', iss: 'x' })
    v.responder('https://faro.esme.app/conectado')
    await buena
  })

  it('una ruta rara (//, ///, //otro-host/esme/vuelta) no tumba el servidor ni cuenta como la vuelta', async () => {
    const v = await abrir()
    const port = new URL(v.url).port
    for (const ruta of ['//', '///', `//127.0.0.1:${port}/esme/vuelta?code=c&state=${ESTADO}`, `//x/esme/vuelta?code=c&state=${ESTADO}`, '*']) {
      expect(await pedirRuta(v, ruta), ruta).toBe(404)
    }
    const buena = pedir(`${v.url}?code=c&state=${ESTADO}&iss=x`)
    expect(await v.resultado).toEqual({ code: 'c', iss: 'x' })
    v.responder('https://faro.esme.app/conectado')
    expect((await buena).status).toBe(303)
  })

  it('mientras el navegador de la primera espera, una segunda respuesta (aun con el estado bueno) no la pisa', async () => {
    const v = await abrir()
    const primera = pedir(`${v.url}?code=uno&state=${ESTADO}&iss=x`)
    expect(await v.resultado).toEqual({ code: 'uno', iss: 'x' })
    expect((await pedir(`${v.url}?code=dos&state=${ESTADO}&iss=x`)).status).toBe(410)
    v.responder('https://faro.esme.app/conectado')
    expect(await primera).toMatchObject({ status: 303, location: 'https://faro.esme.app/conectado' })
  })

  it('solo escucha en este equipo: por la red local no se llega', async () => {
    const fuera = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)
    if (!fuera) return   // sin una red que no sea la de este equipo no hay nada que probar
    const v = await abrir()
    await expect(pedir(`http://${fuera.address}:${new URL(v.url).port}/esme/vuelta?code=c&state=${ESTADO}`, `127.0.0.1:${new URL(v.url).port}`)).rejects.toThrow()
  })

  it('una sola respuesta: la segunda ya no vale', async () => {
    const v = await abrir()
    const primera = pedir(`${v.url}?code=uno&state=${ESTADO}&iss=x`)
    await v.resultado
    v.responder('https://faro.esme.app/conectado')
    await primera
    await expect(pedir(`${v.url}?code=dos&state=${ESTADO}&iss=x`)).rejects.toThrow()   // ya cerró
  })

  it('cerrar deja de escuchar y termina la espera sin código', async () => {
    const v = await abrir()
    v.cerrar()
    expect(await v.resultado).toEqual({ cerrada: true })
    await expect(pedir(`${v.url}?code=c&state=${ESTADO}`)).rejects.toThrow()
  })

  it('pasado el plazo deja de escuchar y lo dice (caducada); dentro del plazo, la respuesta cuenta', async () => {
    const v = await abrir()
    v.plazo(30)
    expect(await v.resultado).toEqual({ caducada: true })
    await expect(pedir(`${v.url}?code=c&state=${ESTADO}`)).rejects.toThrow()
    const w = await abrir()
    w.plazo(5_000)
    const r = pedir(`${w.url}?code=c&state=${ESTADO}&iss=x`)
    expect(await w.resultado).toEqual({ code: 'c', iss: 'x' })
    w.responder('https://faro.esme.app/conectado')
    expect((await r).status).toBe(303)
  })

  it('si Esme no dice adónde mandar el navegador, se le contesta igual (no se queda colgado)', async () => {
    const v = await abrir({ tope: 50 })
    const r = pedir(`${v.url}?code=c&state=${ESTADO}&iss=x`)
    await v.resultado
    const res = await r
    expect(res.status).toBe(200)
    expect(res.cuerpo).toMatch(/Esme/)
  })
})
