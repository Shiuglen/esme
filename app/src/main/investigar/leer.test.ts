import { describe, expect, it } from 'vitest'
import { esDireccionPrivada, leerFuente } from './leer'

const respuesta = (cuerpo: string, o: { status?: number; tipo?: string; url?: string } = {}) =>
  (async () => { const r = new Response(cuerpo, { status: o.status ?? 200, headers: { 'content-type': o.tipo ?? 'text/html' } }); Object.defineProperty(r, 'url', { value: o.url ?? '' }); return r }) as unknown as typeof fetch

describe('leer una fuente', () => {
  it('no entra en tu ordenador ni en tu red', () => {
    for (const u of ['http://localhost:8080/', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://192.168.1.1/', 'http://172.16.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://router.local/', 'http://100.101.1.1/', 'nada'])
      expect(esDireccionPrivada(u), u).toBe(true)
    for (const u of ['https://www.boe.es/x', 'https://172.15.0.1/', 'https://8.8.8.8/'])
      expect(esDireccionPrivada(u), u).toBe(false)
  })
  it('se niega antes de pedir nada, y también si una redirección lleva a tu red', async () => {
    let pedidas = 0
    const f = (async () => { pedidas++; return new Response('') }) as unknown as typeof fetch
    await expect(leerFuente('http://127.0.0.1:9000/', f)).rejects.toThrow('tu red')
    expect(pedidas).toBe(0)
    await expect(leerFuente('https://ej.org/', respuesta('<p>hola</p>', { url: 'http://192.168.0.1/admin' }))).rejects.toThrow('tu red')
  })
  it('una redirección a tu red no llega a pedirse: cada salto se mira antes', async () => {
    const pedidas: string[] = []
    const f = (async (u: string, o: RequestInit) => {
      pedidas.push(u)
      expect(o.redirect).toBe('manual')
      if (u === 'https://ej.org/a') return new Response('', { status: 302, headers: { location: '/b' } })
      if (u === 'https://ej.org/b') return new Response('', { status: 301, headers: { location: 'http://192.168.1.1/reiniciar' } })
      return new Response('<p>no debería llegar</p>', { headers: { 'content-type': 'text/html' } })
    }) as unknown as typeof fetch
    await expect(leerFuente('https://ej.org/a', f)).rejects.toThrow('tu red')
    expect(pedidas).toEqual(['https://ej.org/a', 'https://ej.org/b'])
  })
  it('sigue redirecciones buenas (relativas también) hasta un tope', async () => {
    const f = (async (u: string) => u === 'https://ej.org/viejo'
      ? new Response('', { status: 308, headers: { location: 'https://ej.org/nuevo' } })
      : new Response('<title>Nueva</title><p>Texto de la página nueva.</p>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch
    const r = await leerFuente('https://ej.org/viejo', f)
    expect(r.url).toBe('https://ej.org/nuevo')
    expect(r.texto).toContain('Texto de la página nueva.')
    const bucle = (async () => new Response('', { status: 302, headers: { location: 'https://ej.org/otra' } })) as unknown as typeof fetch
    await expect(leerFuente('https://ej.org/x', bucle)).rejects.toThrow('demasiadas')
    const raro = (async () => new Response('', { status: 302, headers: { location: 'file:///etc/passwd' } })) as unknown as typeof fetch
    await expect(leerFuente('https://ej.org/x', raro)).rejects.toThrow('http')
  })
  it('guarda mucho más texto que leer_web: la cita del final de una página larga también se comprueba', async () => {
    const largo = `<html><head><title>Larga</title></head><body>${'<p>Relleno de la página para hacerla larga.</p>'.repeat(800)}<p>La frase del final que se cita.</p></body></html>`
    const r = await leerFuente('https://ej.org/larga', respuesta(largo))
    expect(r.titulo).toBe('Larga')
    expect(r.texto.length).toBeGreaterThan(12_000)
    expect(r.texto).toContain('La frase del final que se cita.')
  })
  it('un error de la página se dice', async () => {
    await expect(leerFuente('https://ej.org/x', respuesta('', { status: 404 }))).rejects.toThrow('404')
    await expect(leerFuente('https://ej.org/x.png', respuesta('x', { tipo: 'image/png' }))).rejects.toThrow('texto')
  })
})
