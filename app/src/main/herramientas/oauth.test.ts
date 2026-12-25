import { describe, it, expect, vi } from 'vitest'
import { esperarCodigo, ProveedorOAuth, SinSesion } from './oauth'

const almacen = () => { const m = new Map<string, string>(); return { m, get: (k: string) => m.get(k), set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) } }

describe('el proveedor de OAuth de cada herramienta', () => {
  it('guarda cliente y tokens en el llavero (cifrado) y los recupera', async () => {
    const a = almacen(); const p = new ProveedorOAuth('figma', a, { interactivo: true, abrir: vi.fn(), puerto: 1 })
    expect(await p.tokens()).toBeUndefined()
    await p.saveClientInformation({ client_id: 'c1' })
    await p.saveTokens({ access_token: 't', token_type: 'Bearer' })
    const otro = new ProveedorOAuth('figma', a, { interactivo: false, abrir: vi.fn(), puerto: 1 })
    expect(await otro.clientInformation()).toEqual({ client_id: 'c1' })
    expect(await otro.tokens()).toEqual({ access_token: 't', token_type: 'Bearer' })
    expect([...a.m.keys()]).toEqual(['mcp:figma:__oauth'])
  })
  it('se registra como Esme con la dirección local de vuelta, sin secreto de cliente', () => {
    const p = new ProveedorOAuth('figma', almacen(), { interactivo: true, abrir: vi.fn(), puerto: 33418 })
    expect(String(p.redirectUrl)).toBe('http://127.0.0.1:33418/callback')
    expect(p.clientMetadata).toMatchObject({ client_name: 'Esme', redirect_uris: ['http://127.0.0.1:33418/callback'], token_endpoint_auth_method: 'none' })
    // 2026-07-28: el registro dice qué clase de aplicación es (un OIDC tomaría «web» y rechazaría la vuelta local)
    expect(p.clientMetadata.application_type).toBe('native')
  })
  it('solo abre el navegador cuando lo pides tú (al conectar); en medio de una conversación avisa de que falta la sesión', async () => {
    const abrir = vi.fn()
    await new ProveedorOAuth('figma', almacen(), { interactivo: true, abrir, puerto: 1 }).redirectToAuthorization(new URL('https://figma.com/oauth?x=1'))
    expect(abrir).toHaveBeenCalledWith('https://figma.com/oauth?x=1')
    await expect(new ProveedorOAuth('figma', almacen(), { interactivo: false, abrir, puerto: 1 }).redirectToAuthorization(new URL('https://figma.com/oauth'))).rejects.toBeInstanceOf(SinSesion)
    expect(abrir).toHaveBeenCalledTimes(1)
  })
  it('olvidar las credenciales que el servidor rechaza', async () => {
    const a = almacen(); const p = new ProveedorOAuth('figma', a, { interactivo: true, abrir: vi.fn(), puerto: 1 })
    await p.saveTokens({ access_token: 't', token_type: 'Bearer' }); await p.saveClientInformation({ client_id: 'c' })
    await p.invalidateCredentials('tokens')
    expect(await p.tokens()).toBeUndefined(); expect(await p.clientInformation()).toEqual({ client_id: 'c' })
  })
})

describe('esperar la vuelta del navegador', () => {
  // Puertos fijos por debajo de 32768: los de arriba los reparte el sistema a quien pide «el puerto 0»,
  // y otra prueba que abre su servidor a la vez puede llevarse justo el nuestro (EADDRINUSE).
  it('recibe el código en la dirección local y contesta con una página amable', async () => {
    const espera = esperarCodigo(23499, 5000)
    await new Promise((r) => setTimeout(r, 50))
    const r = await fetch('http://127.0.0.1:23499/callback?code=abc&state=s1')
    expect(r.status).toBe(200); expect(await r.text()).toMatch(/Esme/)
    expect(await espera).toEqual({ code: 'abc', state: 's1' })
  })
  it('recoge el iss de la vuelta tal cual (RFC 9207), para que se compare con el emisor antes de canjear el código', async () => {
    const espera = esperarCodigo(23496, 5000)
    await new Promise((r) => setTimeout(r, 50))
    await fetch(`http://127.0.0.1:23496/callback?code=abc&state=s1&iss=${encodeURIComponent('https://Auth.Ejemplo.com/')}`)
    expect(await espera).toEqual({ code: 'abc', state: 's1', iss: 'https://Auth.Ejemplo.com/' })
  })
  it('si el servicio devuelve un error o nadie vuelve a tiempo, se dice', async () => {
    const espera = esperarCodigo(23498, 5000)
    await new Promise((r) => setTimeout(r, 50))
    void fetch('http://127.0.0.1:23498/callback?error=access_denied').catch(() => {})
    await expect(espera).rejects.toThrow(/access_denied/)
    await expect(esperarCodigo(23497, 50)).rejects.toThrow(/tiempo/)
  })
})
