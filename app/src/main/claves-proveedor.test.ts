import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { anotarEstado, claveDeOtro, DONDE_CLAVES, guardarClave, idDeProveedorConClave, leerEstados, limpiarClave, problemaDeForma, probarClave } from './claves-proveedor'

const respuesta = (status: number) => new Response('{}', { status })
const fetchCon = (...estados: number[]) => {
  const f = vi.fn<typeof fetch>()
  for (const s of estados) f.mockResolvedValueOnce(respuesta(s))
  return f
}

describe('limpiar lo que se pega', () => {
  it('quita espacios, saltos de línea, comillas, «Bearer» y la variable de entorno', () => {
    expect(limpiarClave('  sk-or-v1-abc123\n')).toBe('sk-or-v1-abc123')
    expect(limpiarClave('sk-ant-api03-abc\n  def')).toBe('sk-ant-api03-abcdef')
    expect(limpiarClave('"gsk_abcdef"')).toBe('gsk_abcdef')
    expect(limpiarClave("'gsk_abcdef'")).toBe('gsk_abcdef')
    expect(limpiarClave('Bearer sk-proj-xyz')).toBe('sk-proj-xyz')
    expect(limpiarClave('OPENROUTER_API_KEY=sk-or-v1-abc')).toBe('sk-or-v1-abc')
    expect(limpiarClave('export ANTHROPIC_API_KEY="sk-ant-xyz"')).toBe('sk-ant-xyz')
  })
})

describe('la forma de una clave', () => {
  it('una clave normal vale', () => {
    expect(problemaDeForma('openrouter', 'sk-or-v1-0123456789abcdef')).toBeNull()
    expect(problemaDeForma('mistral', 'test0000000000000000000000000001')).toBeNull()
  })
  it('vacía, demasiado corta, demasiado larga o con caracteres raros, no', () => {
    expect(problemaDeForma('openai', '')).toMatch(/vacía/)
    expect(problemaDeForma('openai', 'sk-1')).toMatch(/corta/)
    expect(problemaDeForma('openai', 'sk-' + 'a'.repeat(600))).toMatch(/larga/)
    expect(problemaDeForma('openai', 'sk-ñandú-1234567890')).toMatch(/caracteres/)
  })
  it('la clave de otro proveedor se reconoce y se dice cuál es', () => {
    expect(claveDeOtro('anthropic', 'sk-or-v1-0123456789')).toBe('openrouter')
    expect(problemaDeForma('anthropic', 'sk-or-v1-0123456789')).toMatch(/OpenRouter/)
    expect(problemaDeForma('openai', 'sk-ant-api03-0123456789')).toMatch(/Anthropic/)
    expect(problemaDeForma('openrouter', 'AIzaSyD0123456789abcdef')).toMatch(/Google/)
    expect(claveDeOtro('openrouter', 'sk-or-v1-0123456789')).toBeNull()
    expect(claveDeOtro('openai', 'sk-proj-0123456789')).toBeNull()   // «sk-» a secas no es de nadie en particular
  })
})

describe('qué proveedores aceptan una clave desde la ventana', () => {
  it('solo los de API que la necesitan: ni los locales ni el token de la mente', () => {
    expect(idDeProveedorConClave('openrouter')).toBe(true)
    expect(idDeProveedorConClave('anthropic')).toBe(true)
    expect(idDeProveedorConClave('ollama')).toBe(false)
    expect(idDeProveedorConClave('mente')).toBe(false)
    expect(idDeProveedorConClave('equipo')).toBe(false)
    expect(idDeProveedorConClave('mcp:x:y')).toBe(false)
    expect(idDeProveedorConClave(42)).toBe(false)
  })
})

describe('probar la clave con el proveedor', () => {
  it('aceptada: el proveedor contesta 200 a una petición que pide clave', async () => {
    const f = fetchCon(200)
    expect((await probarClave('openai', 'sk-proj-abc', f)).estado).toBe('valida')
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/models')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-proj-abc')
  })
  it('rechazada: 401 o 403', async () => {
    expect((await probarClave('groq', 'gsk_mal', fetchCon(401))).estado).toBe('rechazada')
    expect((await probarClave('mistral', 'mal', fetchCon(403))).estado).toBe('rechazada')
  })
  it('Anthropic se prueba con su cabecera, no con Bearer', async () => {
    const f = fetchCon(200)
    await probarClave('anthropic', 'sk-ant-abc', f)
    const h = f.mock.calls[0][1]?.headers as Record<string, string>
    expect(h['x-api-key']).toBe('sk-ant-abc')
    expect(h.Authorization).toBeUndefined()
  })
  it('Google: la clave va en la URL, y un 400 es una clave que no vale', async () => {
    const f = fetchCon(400)
    expect((await probarClave('google', 'AIzaMal', f)).estado).toBe('rechazada')
    expect(f.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models?key=AIzaMal')
  })
  it('OpenRouter: su lista de modelos es pública, así que se pregunta por la propia clave', async () => {
    const f = fetchCon(401)
    expect((await probarClave('openrouter', 'sk-or-v1-mal', f)).estado).toBe('rechazada')
    expect(f.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/key')
    const g = fetchCon(404, 200)   // si la ruta nueva no existe, la de antes
    expect((await probarClave('openrouter', 'sk-or-v1-bien', g)).estado).toBe('valida')
    expect(g.mock.calls[1][0]).toBe('https://openrouter.ai/api/v1/auth/key')
  })
  it('sin red, con el proveedor caído o limitando, no se sabe: se guarda y se dice', async () => {
    const sinRed = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'))
    const r = await probarClave('openai', 'sk-x', sinRed)
    expect(r.estado).toBe('sin-comprobar')
    expect(r.detalle).toMatch(/No pude hablar con OpenAI/)
    expect((await probarClave('openai', 'sk-x', fetchCon(503))).estado).toBe('sin-comprobar')
    expect(await probarClave('openai', 'sk-x', fetchCon(429))).toMatchObject({ estado: 'sin-comprobar', detalle: expect.stringMatching(/limitando/) })
  })
  it('los que no dejan comprobar sin gastar no se prueban', async () => {
    const f = fetchCon()
    expect((await probarClave('perplexity', 'pplx-abc', f)).estado).toBe('sin-comprobar')
    expect(f).not.toHaveBeenCalled()
  })
  it('la clave nunca aparece en lo que se cuenta', async () => {
    for (const s of [200, 401, 404, 500]) {
      const r = await probarClave('deepseek', 'sk-secreta-123456', fetchCon(s, s))
      expect(r.detalle).not.toContain('secreta')
    }
  })
  it('el sitio donde se pegan las claves existe con ese nombre', () => {
    expect(DONDE_CLAVES).toBe('Ajustes › Proveedores › Tus claves')
  })
})

describe('guardar una clave desde la ventana', () => {
  const llavero = () => ({ guardar: vi.fn(), anotar: vi.fn() })
  it('limpia, comprueba y guarda lo limpio con su estado', async () => {
    const l = llavero()
    const r = await guardarClave('openai', '  "sk-proj-0123456789"\n', l, fetchCon(200))
    expect(r).toMatchObject({ ok: true, estado: 'valida' })
    expect(l.guardar).toHaveBeenCalledWith('openai', 'sk-proj-0123456789')
    expect(l.anotar).toHaveBeenCalledWith('openai', 'valida')
  })
  it('lo que el proveedor rechaza no se guarda', async () => {
    const l = llavero()
    const r = await guardarClave('openai', 'sk-proj-0123456789', l, fetchCon(401))
    expect(r.ok).toBe(false)
    expect(l.guardar).not.toHaveBeenCalled()
  })
  it('sin poder comprobar, se guarda y se dice', async () => {
    const l = llavero()
    const r = await guardarClave('openai', 'sk-proj-0123456789', l, fetchCon(503))
    expect(r).toMatchObject({ ok: true, estado: 'sin-comprobar' })
    expect(l.guardar).toHaveBeenCalled()
  })
  it('la ventana no puede pisar las llaves internas ni guardar algo que no es una clave', async () => {
    const f = fetchCon()
    for (const id of ['mente', 'equipo', 'brave', 'mcp:x:TOKEN', 'ollama', '__proto__']) {
      const l = llavero()
      expect((await guardarClave(id, 'sk-proj-0123456789', l, f)).ok).toBe(false)
      expect(l.guardar).not.toHaveBeenCalled()
    }
    const l = llavero()
    expect((await guardarClave('openai', 'sk-ant-api03-0123456789', l, f)).ok).toBe(false)   // la de otro
    expect((await guardarClave('openai', { a: 1 }, l, f)).ok).toBe(false)
    expect(l.guardar).not.toHaveBeenCalled()
    expect(f).not.toHaveBeenCalled()   // lo que no tiene forma de clave ni siquiera sale a la red
  })
})

describe('lo que se recuerda de cada clave (nunca la clave)', () => {
  it('se anota, se lee y se olvida; un fichero roto no rompe nada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claves-'))
    const fichero = join(dir, 'estado.json')
    expect(leerEstados(fichero)).toEqual({})
    anotarEstado(fichero, 'openai', 'valida', new Date('2026-11-08T10:00:00Z'))
    anotarEstado(fichero, 'groq', 'sin-comprobar', new Date('2026-11-08T11:00:00Z'))
    expect(leerEstados(fichero)).toEqual({ openai: { estado: 'valida', cuando: '2026-11-08T10:00:00.000Z' }, groq: { estado: 'sin-comprobar', cuando: '2026-11-08T11:00:00.000Z' } })
    anotarEstado(fichero, 'openai', null)
    expect(Object.keys(leerEstados(fichero))).toEqual(['groq'])
    writeFileSync(fichero, '{ roto')
    expect(leerEstados(fichero)).toEqual({})
    writeFileSync(fichero, JSON.stringify({ mente: { estado: 'valida', cuando: 'x' }, openai: { estado: 'rara', cuando: 'x' } }))
    expect(leerEstados(fichero)).toEqual({})
  })
})

describe('cada proveedor con clave dice dónde se saca', () => {
  it('con un enlace https (la ventana solo abre fuera enlaces https)', async () => {
    const { PROVIDERS } = await import('./providers')
    for (const p of PROVIDERS.filter((x) => idDeProveedorConClave(x.id))) expect(p.claveEn, p.id).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/)
  })
})
